import type { RequestContext, Route, RpcResult } from "./context.ts";
import { createStaffAccount, updateStaffAccount } from "./staff.ts";
import {
  isRecord,
  isUuid,
  pageOffset,
  parseAvailability,
  parseCategoryCreate,
  parseCategoryPatch,
  parseMenuItemCreate,
  parseMenuItemPatch,
  parseOutletCreate,
  parseOutletPatch,
  parsePagination,
  parseResolveMenu,
  parseStaffCreate,
  parseStaffPatch,
  parseTableCreate,
  parseTablePatch,
} from "./validation.ts";

function menuItemOut(ctx: RequestContext, row: unknown): unknown {
  if (!isRecord(row)) return row;
  const path = typeof row.image_path === "string" ? row.image_path : null;
  return { ...row, image_url: ctx.imageUrl(path) };
}

function resolveOut(ctx: RequestContext, data: unknown): unknown {
  if (!isRecord(data) || !Array.isArray(data.outlets)) return data;
  const outlets = data.outlets.map((outlet) => {
    if (!isRecord(outlet) || !Array.isArray(outlet.categories)) return outlet;
    const categories = outlet.categories.map((category) => {
      if (!isRecord(category) || !Array.isArray(category.items)) return category;
      const items = category.items.map((item) => {
        if (!isRecord(item)) return item;
        const path = typeof item.image_path === "string" ? item.image_path : null;
        return {
          id: item.id,
          name: item.name,
          description: item.description,
          price: item.price,
          image_url: ctx.imageUrl(path),
        };
      });
      return { ...category, items };
    });
    return { ...outlet, categories };
  });
  return { ...data, outlets };
}

function rpcJson(ctx: RequestContext, result: RpcResult): Response {
  if (!result.ok) return ctx.fail(result.code, result.message);
  return ctx.json(result.data);
}

async function readBody(ctx: RequestContext): Promise<unknown | Response> {
  const body = await ctx.readJson();
  if (!body.ok) return ctx.fail(body.code);
  return body.value;
}

async function list(
  ctx: RequestContext,
  rpcName: string,
  filter: string,
  args: Record<string, unknown> = {},
  transform: (row: unknown) => unknown = (row) => row,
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
  const items = (hasMore ? result.data.slice(0, page.limit) : result.data).map(transform);
  return ctx.json({
    items,
    next_cursor: hasMore ? pageOffset(page.limit, page.offset, filter) : null,
  });
}

function idOrFail(ctx: RequestContext, raw: string): string | Response {
  return isUuid(raw) ? raw : ctx.fail("VALIDATION_ERROR");
}

export const masterRoutes: Route[] = [
  {
    public: true,
    pattern: /^\/v1\/menu\/resolve$/,
    methods: {
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseResolveMenu(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        const result = await ctx.rpc("resolve_menu", { p_table_token: input.table_token }, false);
        if (!result.ok) return ctx.fail(result.code, result.message);
        return ctx.json(resolveOut(ctx, result.data));
      },
    },
  },
  {
    pattern: /^\/v1\/outlets$/,
    methods: {
      GET: (ctx) => list(ctx, "list_outlets", "outlets"),
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseOutletCreate(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("create_outlet", { p_payload: input }));
      },
    },
  },
  {
    pattern: /^\/v1\/outlets\/([^/]+)$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const patch = parseOutletPatch(raw);
        if (!patch) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("update_outlet", { p_outlet_id: id, p_patch: patch }));
      },
    },
  },
  {
    pattern: /^\/v1\/outlets\/([^/]+)\/categories$/,
    methods: {
      GET: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return await list(ctx, "list_categories", `categories:${id}`, { p_outlet_id: id });
      },
      POST: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseCategoryCreate(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("create_category", {
          p_outlet_id: id,
          p_payload: input,
        }));
      },
    },
  },
  {
    pattern: /^\/v1\/categories\/([^/]+)$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const patch = parseCategoryPatch(raw);
        if (!patch) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("update_category", {
          p_category_id: id,
          p_patch: patch,
        }));
      },
    },
  },
  {
    pattern: /^\/v1\/outlets\/([^/]+)\/menu-items$/,
    methods: {
      GET: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return await list(
          ctx,
          "list_menu_items",
          `menu-items:${id}`,
          { p_outlet_id: id },
          (row) => menuItemOut(ctx, row),
        );
      },
      POST: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseMenuItemCreate(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        const result = await ctx.rpc("create_menu_item", {
          p_outlet_id: id,
          p_payload: input,
        });
        if (!result.ok) return ctx.fail(result.code, result.message);
        return ctx.json(menuItemOut(ctx, result.data));
      },
    },
  },
  {
    pattern: /^\/v1\/menu-items\/([^/]+)$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const patch = parseMenuItemPatch(raw);
        if (!patch) return ctx.fail("VALIDATION_ERROR");
        const result = await ctx.rpc("update_menu_item", {
          p_item_id: id,
          p_patch: patch,
        });
        if (!result.ok) return ctx.fail(result.code, result.message);
        return ctx.json(menuItemOut(ctx, result.data));
      },
    },
  },
  {
    pattern: /^\/v1\/menu-items\/([^/]+)\/availability$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseAvailability(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("set_menu_availability", {
          p_item_id: id,
          p_is_available: input.is_available,
        }));
      },
    },
  },
  {
    pattern: /^\/v1\/tables$/,
    methods: {
      GET: (ctx) => list(ctx, "list_tables", "tables"),
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseTableCreate(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("create_table", { p_payload: input }));
      },
    },
  },
  {
    pattern: /^\/v1\/tables\/([^/]+)$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const patch = parseTablePatch(raw);
        if (!patch) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await ctx.rpc("update_table", {
          p_table_id: id,
          p_patch: patch,
        }));
      },
    },
  },
  {
    pattern: /^\/v1\/tables\/([^/]+)\/rotate-token$/,
    methods: {
      POST: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        return rpcJson(ctx, await ctx.rpc("rotate_table_token", { p_table_id: id }));
      },
    },
  },
  {
    pattern: /^\/v1\/staff$/,
    methods: {
      GET: (ctx) => list(ctx, "list_staff", "staff"),
      POST: async (ctx) => {
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseStaffCreate(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await createStaffAccount(ctx, input));
      },
    },
  },
  {
    pattern: /^\/v1\/staff\/([^/]+)$/,
    methods: {
      PATCH: async (ctx, match) => {
        const id = idOrFail(ctx, match[1]);
        if (id instanceof Response) return id;
        const raw = await readBody(ctx);
        if (raw instanceof Response) return raw;
        const input = parseStaffPatch(raw);
        if (!input) return ctx.fail("VALIDATION_ERROR");
        return rpcJson(ctx, await updateStaffAccount(ctx, id, input.is_active));
      },
    },
  },
];
