import {
  cancelQris,
  chargeObservation,
  chargeQris,
  classifyStatusResult,
  getQrisStatus,
  type Gateway,
  type GatewayConfigSource,
  isRecord,
  parseMidtransTime,
  parsePaymentContext,
  type PaymentContext,
  qrUrlFromPayload,
  resolveGateway,
  type StatusObservation,
  validateCancelBody,
  validateChargeBody,
} from "./midtrans.ts";
import type { RpcCall } from "./service-rpc.ts";

export interface QrisMutationResult {
  ok: boolean;
  applied: boolean;
  outcome: string;
  order: Record<string, unknown> | null;
}

function parseMutation(value: unknown): QrisMutationResult {
  if (!isRecord(value)) {
    return { ok: false, applied: false, outcome: "invalid_response", order: null };
  }
  return {
    ok: true,
    applied: value.applied === true,
    outcome: typeof value.outcome === "string" ? value.outcome : "unknown",
    order: isRecord(value.order) ? value.order : null,
  };
}

function failedMutation(): QrisMutationResult {
  return { ok: false, applied: false, outcome: "rpc_error", order: null };
}

export async function applyQrisObservation(
  call: RpcCall,
  paymentId: string,
  observation: StatusObservation,
): Promise<QrisMutationResult> {
  const result = await call("apply_qris_status", {
    p_payment_id: paymentId,
    p_observation: observation,
  });
  return result.ok ? parseMutation(result.data) : failedMutation();
}

export async function recordQrisFailure(
  call: RpcCall,
  paymentId: string,
  source: "charge" | "reconcile" | "cancel",
  outcome: string,
  final: boolean,
): Promise<QrisMutationResult> {
  const result = await call("record_qris_failure", {
    p_payment_id: paymentId,
    p_source: source,
    p_outcome: outcome,
    p_final: final,
  });
  return result.ok ? parseMutation(result.data) : failedMutation();
}

export async function getQrisPaymentContext(
  call: RpcCall,
  orderId: string,
): Promise<PaymentContext | null> {
  const result = await call("get_qris_payment_context", { p_order_id: orderId });
  if (!result.ok) return null;
  return parsePaymentContext(result.data);
}

function classificationOutcome(kind: string): string {
  switch (kind) {
    case "timeout":
      return "timeout";
    case "gateway_error":
      return "gateway_error";
    default:
      return "invalid_response";
  }
}

function chargeErrorKind(status: number, body: unknown): "final" | "config" | "gateway" {
  let code: number | null = null;
  if (status >= 400) code = status;
  if (isRecord(body) && typeof body.status_code === "string") {
    const parsed = Number(body.status_code);
    if (Number.isInteger(parsed) && (code === null || status < 400)) code = parsed;
  }
  if (code === 400 || code === 402) return "final";
  if (code === 401 || code === 403 || code === 404 || code === 405) return "config";
  return "gateway";
}

async function observeAfterChargeError(
  call: RpcCall,
  context: PaymentContext,
  gateway: Gateway,
  source: "charge" | "reconcile",
  status: number,
  body: unknown,
): Promise<QrisMutationResult> {
  const statusResult = await getQrisStatus(gateway, context.provider_ref);
  const classified = classifyStatusResult(statusResult, context, gateway, source);
  if (classified.kind === "ok") {
    return await applyQrisObservation(call, context.payment_id, classified.extraction.observation);
  }
  if (classified.kind === "not_found") {
    if (chargeErrorKind(status, body) === "final") {
      return await recordQrisFailure(call, context.payment_id, source, "rejected", true);
    }
    const outcome = status >= 500 || status === 429 ? "gateway_error" : "config_error";
    return await recordQrisFailure(call, context.payment_id, source, outcome, false);
  }
  if (classified.kind === "timeout") {
    return await recordQrisFailure(call, context.payment_id, source, "timeout", false);
  }
  if (classified.kind === "invalid" || classified.kind === "mismatch") {
    return await recordQrisFailure(call, context.payment_id, source, "invalid_response", false);
  }
  return await recordQrisFailure(call, context.payment_id, source, "gateway_error", false);
}

export async function processQrisCharge(
  call: RpcCall,
  config: GatewayConfigSource,
  context: PaymentContext,
  source: "charge" | "reconcile",
  checkExisting = false,
): Promise<QrisMutationResult> {
  const gateway = resolveGateway(context, config);
  if (!gateway) {
    return await recordQrisFailure(call, context.payment_id, source, "config_error", false);
  }
  if (checkExisting) {
    // Retries reuse the same merchant reference. Check the provider first so a
    // previous ambiguous attempt that created the bill is never charged twice.
    const statusResult = await getQrisStatus(gateway, context.provider_ref);
    const classified = classifyStatusResult(statusResult, context, gateway, source);
    if (classified.kind === "ok") {
      return await applyQrisObservation(
        call,
        context.payment_id,
        classified.extraction.observation,
      );
    }
    if (classified.kind !== "not_found") {
      if (classified.kind === "mismatch" || classified.kind === "invalid") {
        return await recordQrisFailure(
          call,
          context.payment_id,
          source,
          "invalid_response",
          false,
        );
      }
      return await recordQrisFailure(
        call,
        context.payment_id,
        source,
        classificationOutcome(classified.kind),
        false,
      );
    }
  }
  const result = await chargeQris(gateway, context);
  if (result.kind === "timeout") {
    return await recordQrisFailure(call, context.payment_id, source, "timeout", false);
  }
  if (result.kind === "network_error") {
    return await recordQrisFailure(call, context.payment_id, source, "network_error", false);
  }
  if (result.status >= 200 && result.status < 300) {
    const parsed = validateChargeBody(result.body, context);
    if (parsed.ok) {
      if (parsed.status === "pending") {
        const statusResult = await getQrisStatus(gateway, context.provider_ref);
        const classified = classifyStatusResult(statusResult, context, gateway, source);
        if (classified.kind === "ok") {
          const observation = { ...classified.extraction.observation };
          if (observation.provider_status === "pending") {
            // Status responses typically omit QR actions; keep the explicit QR
            // URL (and expiry, if status omitted it) from the charge response.
            const chargeQr = qrUrlFromPayload(
              result.body,
              gateway.publicBaseUrl,
              parsed.transactionId,
            );
            if (chargeQr) observation.qr_image_url = chargeQr;
            if (!observation.expires_at && isRecord(result.body)) {
              const chargeExpiry = parseMidtransTime(result.body.expiry_time);
              if (chargeExpiry) observation.expires_at = chargeExpiry;
            }
          }
          return await applyQrisObservation(call, context.payment_id, observation);
        }
        if (classified.kind === "mismatch" || classified.kind === "invalid") {
          return await recordQrisFailure(
            call,
            context.payment_id,
            source,
            "invalid_response",
            false,
          );
        }
        const observation = chargeObservation(
          context,
          result.body,
          gateway,
          "pending",
          parsed.transactionId,
          source,
        );
        return await applyQrisObservation(call, context.payment_id, observation);
      }
      const observation: StatusObservation = {
        source,
        provider_status: parsed.status,
        transaction_id: parsed.transactionId,
      };
      return await applyQrisObservation(call, context.payment_id, observation);
    }
    // A 2xx response we cannot trust is ambiguous. Ask the provider whether
    // the bill exists under the same merchant reference before retrying.
    const statusResult = await getQrisStatus(gateway, context.provider_ref);
    const classified = classifyStatusResult(statusResult, context, gateway, source);
    if (classified.kind === "ok") {
      return await applyQrisObservation(
        call,
        context.payment_id,
        classified.extraction.observation,
      );
    }
    return await recordQrisFailure(call, context.payment_id, source, "invalid_response", false);
  }
  return await observeAfterChargeError(
    call,
    context,
    gateway,
    source,
    result.status,
    result.body,
  );
}

export async function cancelAndVerifyQris(
  call: RpcCall,
  config: GatewayConfigSource,
  context: PaymentContext,
): Promise<QrisMutationResult> {
  const gateway = resolveGateway(context, config);
  if (!gateway) {
    return await recordQrisFailure(call, context.payment_id, "cancel", "config_error", false);
  }
  if (!context.transaction_id) {
    return { ok: true, applied: false, outcome: "creating", order: null };
  }
  const cancelResult = await cancelQris(gateway, context.provider_ref);
  let cancelFailure: string | null = null;
  let cancelConfirmed: StatusObservation | null = null;
  if (cancelResult.kind === "timeout") {
    cancelFailure = "timeout";
  } else if (cancelResult.kind === "network_error") {
    cancelFailure = "network_error";
  } else if (cancelResult.status >= 200 && cancelResult.status < 300) {
    const parsed = validateCancelBody(cancelResult.body, context);
    if (parsed.ok && parsed.status !== "pending") {
      cancelConfirmed = parsed.observation;
    }
    if (!parsed.ok) cancelFailure = "invalid_response";
  } else if (cancelResult.status >= 500 || cancelResult.status === 429) {
    cancelFailure = "gateway_error";
  }

  const statusResult = await getQrisStatus(gateway, context.provider_ref);
  const classified = classifyStatusResult(statusResult, context, gateway, "cancel");
  if (classified.kind === "ok") {
    return await applyQrisObservation(
      call,
      context.payment_id,
      classified.extraction.observation,
    );
  }
  if (classified.kind === "not_found") {
    if (cancelConfirmed) {
      return await applyQrisObservation(call, context.payment_id, cancelConfirmed);
    }
    return await recordQrisFailure(
      call,
      context.payment_id,
      "cancel",
      cancelFailure ?? "invalid_response",
      false,
    );
  }
  if (classified.kind === "timeout" || classified.kind === "gateway_error") {
    if (cancelConfirmed) {
      return await applyQrisObservation(call, context.payment_id, cancelConfirmed);
    }
    const outcome = cancelFailure ??
      (classified.kind === "timeout" ? "timeout" : "gateway_error");
    return await recordQrisFailure(call, context.payment_id, "cancel", outcome, false);
  }
  if (cancelConfirmed) {
    return await applyQrisObservation(call, context.payment_id, cancelConfirmed);
  }
  return await recordQrisFailure(
    call,
    context.payment_id,
    "cancel",
    cancelFailure ?? "invalid_response",
    false,
  );
}

export async function reconcileQrisPayment(
  call: RpcCall,
  config: GatewayConfigSource,
  context: PaymentContext,
): Promise<QrisMutationResult | null> {
  const gateway = resolveGateway(context, config);
  if (!gateway) {
    return await recordQrisFailure(call, context.payment_id, "reconcile", "config_error", false);
  }
  const cancelRequested = context.cancel_requested_at !== null;

  if (context.status === "creating" && !context.transaction_id) {
    const statusResult = await getQrisStatus(gateway, context.provider_ref);
    const classified = classifyStatusResult(statusResult, context, gateway, "reconcile");
    if (classified.kind === "ok") {
      const applied = await applyQrisObservation(
        call,
        context.payment_id,
        classified.extraction.observation,
      );
      if (cancelRequested && classified.extraction.status === "pending") {
        const updated = await getQrisPaymentContext(call, context.order_id);
        if (updated && updated.transaction_id) {
          return await cancelAndVerifyQris(call, config, updated);
        }
      }
      return applied;
    }
    if (classified.kind === "not_found") {
      if (cancelRequested) {
        const result = await call("cancel_uncreated_qris_payment", {
          p_payment_id: context.payment_id,
        });
        return result.ok ? parseMutation(result.data) : failedMutation();
      }
      return await processQrisCharge(call, config, context, "reconcile");
    }
    return await recordQrisFailure(
      call,
      context.payment_id,
      "reconcile",
      classificationOutcome(classified.kind),
      false,
    );
  }

  if (context.status === "creating") {
    const statusResult = await getQrisStatus(gateway, context.provider_ref);
    const classified = classifyStatusResult(statusResult, context, gateway, "reconcile");
    if (classified.kind === "ok") {
      const applied = await applyQrisObservation(
        call,
        context.payment_id,
        classified.extraction.observation,
      );
      if (cancelRequested && classified.extraction.status === "pending") {
        const updated = await getQrisPaymentContext(call, context.order_id);
        if (updated && updated.transaction_id) {
          return await cancelAndVerifyQris(call, config, updated);
        }
      }
      return applied;
    }
    if (classified.kind === "not_found" && cancelRequested) {
      // The payment already has a provider transaction id, so request cancel
      // through the gateway instead of treating it as never created.
      return await cancelAndVerifyQris(call, config, context);
    }
    if (classified.kind === "not_found") {
      return await recordQrisFailure(
        call,
        context.payment_id,
        "reconcile",
        "invalid_response",
        false,
      );
    }
    return await recordQrisFailure(
      call,
      context.payment_id,
      "reconcile",
      classificationOutcome(classified.kind),
      false,
    );
  }

  if (context.status === "pending") {
    if (cancelRequested) {
      return await cancelAndVerifyQris(call, config, context);
    }
    const statusResult = await getQrisStatus(gateway, context.provider_ref);
    const classified = classifyStatusResult(statusResult, context, gateway, "reconcile");
    if (classified.kind === "ok") {
      return await applyQrisObservation(
        call,
        context.payment_id,
        classified.extraction.observation,
      );
    }
    if (classified.kind === "not_found") {
      return await recordQrisFailure(
        call,
        context.payment_id,
        "reconcile",
        "invalid_response",
        false,
      );
    }
    return await recordQrisFailure(
      call,
      context.payment_id,
      "reconcile",
      classificationOutcome(classified.kind),
      false,
    );
  }
  return null;
}
