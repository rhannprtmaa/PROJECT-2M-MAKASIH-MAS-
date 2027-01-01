import type { RequestContext, RpcResult } from "./context.ts";
import { isRecord } from "./validation.ts";

export interface StaffCreateInput {
  email: string;
  name: string;
  initial_password: string;
  outlet_id: string;
}

function authUserId(data: unknown): string | null {
  if (!isRecord(data)) return null;
  if (typeof data.id === "string") return data.id;
  if (isRecord(data.user) && typeof data.user.id === "string") return data.user.id;
  return null;
}

export async function createStaffAccount(
  ctx: RequestContext,
  input: StaffCreateInput,
): Promise<RpcResult> {
  const prepared = await ctx.rpc("prepare_staff_create", {
    p_outlet_id: input.outlet_id,
    p_email: input.email,
  });
  if (!prepared.ok) return prepared;
  const plan = isRecord(prepared.data) ? prepared.data : {};
  const businessId = typeof plan.business_id === "string" ? plan.business_id : null;
  if (!businessId) return { ok: false, code: "SERVICE_UNAVAILABLE" };

  if (plan.state === "resume" && typeof plan.user_id === "string") {
    return await ctx.rpc("link_staff_account", {
      p_user_id: plan.user_id,
      p_email: input.email,
      p_name: input.name,
      p_outlet_id: input.outlet_id,
    });
  }
  if (plan.state !== "create") return { ok: false, code: "SERVICE_UNAVAILABLE" };

  const created = await ctx.admin("POST", "/admin/users", {
    email: input.email,
    password: input.initial_password,
    email_confirm: true,
    user_metadata: { name: input.name },
    app_metadata: {
      multipos_business_id: businessId,
      multipos_outlet_id: input.outlet_id,
    },
  });
  if (!created.ok) {
    if (created.unavailable) return { ok: false, code: "SERVICE_UNAVAILABLE" };
    if (created.status === 409 || created.status === 422) {
      return { ok: false, code: "ALREADY_EXISTS" };
    }
    if (created.status === 400) return { ok: false, code: "VALIDATION_ERROR" };
    return { ok: false, code: "SERVICE_UNAVAILABLE" };
  }
  const userId = authUserId(created.data);
  if (!userId) return { ok: false, code: "SERVICE_UNAVAILABLE" };

  const linked = await ctx.rpc("link_staff_account", {
    p_user_id: userId,
    p_email: input.email,
    p_name: input.name,
    p_outlet_id: input.outlet_id,
  });
  if (!linked.ok) {
    // Best-effort cleanup. If deletion also fails, the pending Auth user has no
    // staff membership, and prepare_staff_create can resume linking it safely.
    await ctx.admin("DELETE", `/admin/users/${encodeURIComponent(userId)}`);
  }
  return linked;
}

export async function updateStaffAccount(
  ctx: RequestContext,
  userId: string,
  isActive: boolean,
): Promise<RpcResult> {
  const target = await ctx.rpc("staff_target", { p_user_id: userId });
  if (!target.ok) return target;

  const updated = await ctx.admin("PUT", `/admin/users/${encodeURIComponent(userId)}`, {
    ban_duration: isActive ? "none" : "876000h",
  });
  if (!updated.ok) {
    if (updated.unavailable) return { ok: false, code: "SERVICE_UNAVAILABLE" };
    if (updated.status === 404) return { ok: false, code: "NOT_FOUND" };
    return { ok: false, code: "SERVICE_UNAVAILABLE" };
  }
  return await ctx.rpc("set_staff_active", {
    p_user_id: userId,
    p_is_active: isActive,
  });
}
