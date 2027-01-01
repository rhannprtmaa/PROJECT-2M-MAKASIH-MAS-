import {
  classifyStatusResult,
  type GatewayConfigSource,
  getQrisStatus,
  isRecord,
  parsePaymentContext,
  resolveGateway,
  validateNotification,
} from "../_shared/midtrans.ts";
import { applyQrisObservation } from "../_shared/qris.ts";
import { createServiceRpcCaller } from "../_shared/service-rpc.ts";

export interface WebhookConfig extends GatewayConfigSource {
  restUrl: string;
  serviceKey: string;
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function readBody(req: Request, maxBytes = 65536): Promise<string | null> {
  const declared = req.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) return null;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
      size += value.length;
    }
  } catch {
    return null;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}

export function createWebhookHandler(config: WebhookConfig) {
  const request = config.request ?? globalThis.fetch;
  const call = createServiceRpcCaller({
    restUrl: config.restUrl,
    serviceKey: config.serviceKey,
    request,
  });

  async function process(req: Request): Promise<Response> {
    if (req.method !== "POST") return json({ ok: false }, 405);
    const text = await readBody(req);
    if (text === null || text.trim() === "") return json({ ok: true }, 200);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return json({ ok: true }, 200);
    }
    if (
      !isRecord(raw) || typeof raw.order_id !== "string" ||
      raw.order_id.length < 1 || raw.order_id.length > 128
    ) {
      return json({ ok: true }, 200);
    }
    const lookup = await call("get_qris_payment_by_ref", { p_provider_ref: raw.order_id });
    if (!lookup.ok) {
      if (
        lookup.status === 404 || lookup.code === "NOT_FOUND" ||
        lookup.message === "NOT_FOUND"
      ) {
        return json({ ok: true }, 200);
      }
      return json({ ok: false }, 503);
    }
    if (lookup.data === null) return json({ ok: true }, 200);
    const context = parsePaymentContext(lookup.data);
    if (!context) return json({ ok: false }, 503);
    if (context.provider_ref !== raw.order_id) return json({ ok: true }, 200);

    const gateway = resolveGateway(context, { ...config, request });
    if (!gateway) return json({ ok: false }, 503);
    const signatureSecretRef =
      `${context.secret_ref.replace(/_SERVER_KEY$/, "")}_SIGNATURE_SECRET_KEY`;
    const signatureSecret = config.getSecret?.(signatureSecretRef)?.trim() ||
      (context.secret_ref === "MIDTRANS_SERVER_KEY"
        ? config.getSecret?.("MIDTRANS_SIGNATURE_SERVER_KEY")?.trim()
        : undefined) || gateway.serverKey;
    const validation = await validateNotification(raw, context, signatureSecret);
    if (!validation.ok) return json({ ok: true }, 200);

    const statusResult = await getQrisStatus(gateway, context.provider_ref);
    const classified = classifyStatusResult(statusResult, context, gateway, "webhook");
    if (classified.kind === "ok") {
      if (
        validation.transactionId !== null &&
        validation.transactionId !== classified.extraction.transactionId
      ) {
        return json({ ok: true }, 200);
      }
      const applied = await applyQrisObservation(
        call,
        context.payment_id,
        classified.extraction.observation,
      );
      if (!applied.ok) return json({ ok: false }, 503);
      return json({ ok: true }, 200);
    }
    if (classified.kind === "not_found") {
      // The notification passed verification but the server-to-server status
      // check has not caught up yet. Let Midtrans retry the notification.
      return json({ ok: false }, 503);
    }
    if (classified.kind === "timeout" || classified.kind === "gateway_error") {
      return json({ ok: false }, 503);
    }
    return json({ ok: true }, 200);
  }

  return async (req: Request): Promise<Response> => {
    try {
      return await process(req);
    } catch {
      return json({ ok: false }, 503);
    }
  };
}
