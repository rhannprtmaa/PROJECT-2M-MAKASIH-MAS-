import type { RequestContext, Route, RpcResult } from "./context.ts";
import { isRecord, isUuid, pageOffset, parsePagination } from "./validation.ts";
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  parseDateValue,
  parseMoneyInput,
  parseSubOrderStatus,
  parseTableCheckout,
  parseVoidInput,
  parseWalkInCheckout,
  SUB_ORDER_STATUSES,
} from "./validation.ts";

function rpcJson(ctx: RequestContext, result: RpcResult): Response {
  if (!result.ok) return ctx.fail(result.code, result.message);
  return ctx.json(result.data);
}

async function readBody(ctx: RequestContext): Promise<unknown | Response> {
  const body = await ctx.readJson();
  if (!body.ok) return ctx.fail(body.code);
  return body.value;
}

function idOrFail(ctx: RequestContext, raw: string): string | Response {
  return isUuid(raw) ? raw : ctx.fail("VALIDATION_ERROR");
}

function orderToken(ctx: RequestContext): string | null {
  const raw = ctx.headers.get("x-order-token");
  if (raw === null) return null;
  const token = raw.trim();
  return token.length > 0 ? token : null;
}

function checkoutResponse(ctx: RequestContext, result: RpcResult): Response {
  if (!result.ok) return ctx.fail(result.code, result.message);
  if (!isRecord(result.data)) return ctx.fail("SERVICE_UNAVAILABLE");
  const replay = result.data.replay === true;
  return ctx.json(
    { order_token: result.data.order_token, order: result.data.order },
    replay ? 200 : 201,
  );
}

function optionalEnum<T extends string>(
  url: URL,
  name: string,
  allowed: readonly T[],
): { ok: true; value: T | null } | { ok: false } {
  const raw = url.searchParams.get(name);
  if (raw === null) return { ok: true, value: null };
  return (allowed as readonly string[]).includes(raw)
    ? { ok: true, value: raw as T }
    : { ok: false };
}

function optionalDate(
  url: URL,
  name: string,
): { ok: true; value: string | null } | { ok: false } {
  const raw = url.searchParams.get(name);
  if (raw === null) return { ok: true, value: null };
  const date = parseDateValue(raw);
  return date ? { ok: true, value: date } : { ok: false };
}

function optionalUuid(
  url: URL,
  name: string,
): { ok: true; value: string | null } | { ok: false } {
  const raw = url.searchParams.get(name);
  if (raw === null) return { ok: true, value: null };
  return isUuid(raw) ? { ok: true, value: raw } : { ok: false };
}

function optionalOrderNo(
  url: URL,
  name: string,
): { ok: true; value: number | null } | { ok: false } {
  const raw = url.searchParams.get(name);
  if (raw === null) return { ok: true, value: null };
  const match = /^#?([0-9]{1,9})$/.exec(raw);
  if (!match) return { ok: false };
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= 1 && value <= 2147483647
    ? { ok: true, value }
    : { ok: false };
}

async function paginatedList(
  ctx: RequestContext,
  rpcName: string,
  filter: string,
  args: Record<string, unknown>,
): Promise<Response> {
  const page = parsePagination(ctx.url, filter);
  if (!page.ok) return ctx.fail("VALIDATION_ERROR");
  const result = await ctx.rpc(rpcName, {
    ...args,
    p_limit: page.limit + 1,
    p_offset: page.offset,
  });
  if (!result.ok) return ctx.fail(result.code, result.message);
  if (!Array.isArray(result.data)) return ctx.fail("SERVICE_UNAVAILABLE");
  const hasMore = result.data.length > page.limit;
  const items = hasMore ? result.data.slice(0, page.limit) : result.data;
  return ctx.json({
    items,
    next_cursor: hasMore ? pageOffset(page.limit, page.offset, filter) : null,
  });
}

export const orderRoutes: Route[] = [
  {
    public: true,
    pattern: /^\/v1\/orders\/checkout$/,
    methods: {
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseTableCheckout(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        const result = await ctx.rpc("create_table_order", {
          p_table_token: input.table_token,
          p_client_order_id: input.client_order_id,
          p_method: input.payment_method,
          p_items: input.items,
        }, false);
        return checkoutResponse(ctx, result);
      },
    },
  },
  {
    pattern: /^\/v1\/orders\/walk-in$/,
    methods: {
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseWalkInCheckout(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        const result = await ctx.rpc("create_walk_in_order", {
          p_client_order_id: input.client_order_id,
          p_method: input.payment_method,
          p_items: input.items,
        });
        return checkoutResponse(ctx, result);
      },
    },
  },
  {
    public: true,
    pattern: /^\/v1\/order-status$/,
    methods: {
      GET: async (ctx) => {
        const token = orderToken(ctx);
        const result = await ctx.rpc("get_order_status", { p_order_token: token }, false);
        return rpcJson(ctx, result);
      },
    },
  },
  {
    public: true,
    pattern: /^\/v1\/order-status\/request-cashier$/,
    methods: {
      POST: async (ctx) => {
        const token = orderToken(ctx);
        const result = await ctx.rpc("request_cashier", { p_order_token: token }, false);
        return rpcJson(ctx, result);
      },
    },
  },
  {
    pattern: /^\/v1\/orders$/,
    methods: {
      GET: async (ctx) => {
        const status = optionalEnum(ctx.url, "status", ORDER_STATUSES);
        if (!status.ok) return ctx.fail("VALIDATION_ERROR");
        const method = optionalEnum(ctx.url, "payment_method", PAYMENT_METHODS);
        if (!method.ok) return ctx.fail("VALIDATION_ERROR");
        const outletId = optionalUuid(ctx.url, "outlet_id");
        if (!outletId.ok) return ctx.fail("VALIDATION_ERROR");
        const from = optionalDate(ctx.url, "from");
        if (!from.ok) return ctx.fail("VALIDATION_ERROR");
        const to = optionalDate(ctx.url, "to");
        if (!to.ok) return ctx.fail("VALIDATION_ERROR");
        if (from.value && to.value && from.value > to.value) {
          return ctx.fail("VALIDATION_ERROR");
        }
        const orderNo = optionalOrderNo(ctx.url, "order_no");
        if (!orderNo.ok) return ctx.fail("VALIDATION_ERROR");
        const filter = `orders:${JSON.stringify({
          status: status.value,
          payment_method: method.value,
          outlet_id: outletId.value,
          from: from.value,
          to: to.value,
          order_no: orderNo.value,
        })}`;
        return await paginatedList(ctx, "list_orders", filter, {
          p_status: status.value,
          p_payment_method: method.value,
          p_outlet_id: outletId.value,
          p_from: from.value,
          p_to: to.value,
          p_order_no: orderNo.value,
        });
      },
    },
  },
  {
    pattern: /^\/v1\/orders\/([^/]+)$/,
    methods: {
      GET: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return rpcJson(ctx, await ctx.rpc("get_order", { p_order_id: id }));
      },
    },
  },
  {
    pattern: /^\/v1\/orders\/([^/]+)\/confirm-cash-payment$/,
    methods: {
      POST: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return rpcJson(ctx, await ctx.rpc("confirm_cash_payment", { p_order_id: id }));
      },
    },
  },
  {
    pattern: /^\/v1\/orders\/([^/]+)\/void$/,
    methods: {
      POST: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseVoidInput(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(
          ctx,
          await ctx.rpc("void_cash_order", { p_order_id: id, p_reason: input.reason }),
        );
      },
    },
  },
  {
    pattern: /^\/v1\/orders\/([^/]+)\/receipt$/,
    methods: {
      GET: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return rpcJson(ctx, await ctx.rpc("get_receipt", { p_order_id: id }));
      },
    },
  },
  {
    pattern: /^\/v1\/outlets\/([^/]+)\/sub-orders$/,
    methods: {
      GET: async (ctx, match) => {
        const outletId = idOrFail(ctx, match[1]);
        if (outletId instanceof Response) return outletId;
        const statuses = (() => {
          const raw = ctx.url.searchParams.get("status");
          if (raw === null) return { ok: true as const, value: null };
          const parts = raw.split(",").map((part) => part.trim());
          if (
            parts.length === 0 ||
            parts.some((part) => !(SUB_ORDER_STATUSES as readonly string[]).includes(part))
          ) return { ok: false as const };
          return { ok: true as const, value: [...new Set(parts)] };
        })();
        if (!statuses.ok) return ctx.fail("VALIDATION_ERROR");
        const from = optionalDate(ctx.url, "from");
        if (!from.ok) return ctx.fail("VALIDATION_ERROR");
        const to = optionalDate(ctx.url, "to");
        if (!to.ok) return ctx.fail("VALIDATION_ERROR");
        if (from.value && to.value && from.value > to.value) {
          return ctx.fail("VALIDATION_ERROR");
        }
        const filter = `sub-orders:${outletId}:${JSON.stringify({
          status: statuses.value,
          from: from.value,
          to: to.value,
        })}`;
        return await paginatedList(ctx, "list_sub_orders", filter, {
          p_outlet_id: outletId,
          p_status: statuses.value,
          p_from: from.value,
          p_to: to.value,
        });
      },
    },
  },
  {
    pattern: /^\/v1\/sub-orders\/([^/]+)$/,
    methods: {
      GET: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return rpcJson(ctx, await ctx.rpc("get_sub_order", { p_sub_order_id: id }));
      },
    },
  },
  {
    pattern: /^\/v1\/sub-orders\/([^/]+)\/status$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseSubOrderStatus(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(
          ctx,
          await ctx.rpc("set_sub_order_status", {
            p_sub_order_id: id,
            p_status: input.status,
            p_reason: input.reason,
          }),
        );
      },
    },
  },
  {
    pattern: /^\/v1\/shifts$/,
    methods: {
      GET: (ctx) => paginatedList(ctx, "list_shifts", "shifts", {}),
    },
  },
  {
    pattern: /^\/v1\/shifts\/current$/,
    methods: {
      GET: async (ctx) => rpcJson(ctx, await ctx.rpc("get_current_shift", {})),
    },
  },
  {
    pattern: /^\/v1\/shifts\/open$/,
    methods: {
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const amount = parseMoneyInput(raw, "opening_cash");
        if (amount === null) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("open_shift", { p_opening_cash: amount }));
      },
    },
  },
  {
    pattern: /^\/v1\/shifts\/([^/]+)\/close$/,
    methods: {
      POST: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const amount = parseMoneyInput(raw, "actual_cash");
        if (amount === null) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(
          ctx,
          await ctx.rpc("close_shift", { p_shift_id: id, p_actual_cash: amount }),
        );
      },
    },
  },
  {
    pattern: /^\/v1\/dashboard$/,
    methods: {
      GET: async (ctx) => rpcJson(ctx, await ctx.rpc("get_dashboard", {})),
    },
  },
  {
    pattern: /^\/v1\/reports\/sales$/,
    methods: {
      GET: async (ctx) => {
        const from = parseDateValue(ctx.url.searchParams.get("from"));
        const to = parseDateValue(ctx.url.searchParams.get("to"));
        if (!from || !to || from > to) return ctx.fail("VALIDATION_ERROR");
        const outletId = optionalUuid(ctx.url, "outlet_id");
        if (!outletId.ok) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(
          ctx,
          await ctx.rpc("get_sales_report", {
            p_from: from,
            p_to: to,
            p_outlet_id: outletId.value,
          }),
        );
      },
    },
  },
];
