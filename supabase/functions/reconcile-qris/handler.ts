import {
  type GatewayConfigSource,
  parsePaymentContext,
  timingSafeEqualText,
} from "../_shared/midtrans.ts";
import { reconcileQrisPayment, recordQrisFailure } from "../_shared/qris.ts";
import { createServiceRpcCaller } from "../_shared/service-rpc.ts";

export interface ReconcileConfig extends GatewayConfigSource {
  restUrl: string;
  serviceKey: string;
  limit?: number;
  leaseSeconds?: number;
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function createReconcileHandler(config: ReconcileConfig) {
  const request = config.request ?? globalThis.fetch;
  const call = createServiceRpcCaller({
    restUrl: config.restUrl,
    serviceKey: config.serviceKey,
    request,
  });
  const limit = Math.min(Math.max(config.limit ?? 20, 1), 100);
  const leaseSeconds = Math.min(Math.max(config.leaseSeconds ?? 60, 1), 600);

  async function process(req: Request): Promise<Response> {
    if (req.method !== "POST") return json({ ok: false }, 405);
    if (!config.serviceKey) return json({ ok: false }, 503);
    const authorization = req.headers.get("Authorization") ?? "";
    if (!timingSafeEqualText(authorization, `Bearer ${config.serviceKey}`)) {
      return json({ ok: false }, 401);
    }
    const claim = await call("claim_qris_reconcile", {
      p_limit: limit,
      p_lease_seconds: leaseSeconds,
    });
    if (!claim.ok) return json({ ok: false }, 503);
    if (!Array.isArray(claim.data)) return json({ ok: false }, 503);
    let processed = 0;
    let completed = 0;
    for (const item of claim.data) {
      const context = parsePaymentContext(item);
      if (!context) continue;
      processed++;
      try {
        const result = await reconcileQrisPayment(call, { ...config, request }, context);
        if (result?.ok) completed++;
      } catch {
        // Keep processing other bills; the row keeps its lease and will be
        // picked up again with the normal backoff if even this RPC fails.
        await recordQrisFailure(call, context.payment_id, "reconcile", "gateway_error", false);
      }
    }
    return json({ ok: true, claimed: claim.data.length, processed, completed }, 200);
  }

  return async (req: Request): Promise<Response> => {
    try {
      return await process(req);
    } catch {
      return json({ ok: false }, 503);
    }
  };
}
