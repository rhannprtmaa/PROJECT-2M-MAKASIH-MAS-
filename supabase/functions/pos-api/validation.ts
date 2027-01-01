type Dict = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]+\.(jpe?g|png|webp)$/;
export const MAX_RUPIAH = 9007199254740991;

export function isRecord(value: unknown): value is Dict {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function onlyKeys(value: Dict, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function requiredText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length >= 1 && text.length <= max ? text : null;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text) return null;
  return text.length <= max ? text : undefined;
}

function optionalBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function optionalPrice(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  return value >= 0 && value <= MAX_RUPIAH ? value : undefined;
}

export function parseBusiness(value: unknown): { name: string; kind: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ["name", "kind"])) return null;
  const name = requiredText(value.name, 120);
  if (!name) return null;
  const kind = value.kind === undefined ? "kantin" : value.kind;
  if (kind !== "kantin" && kind !== "cafe") return null;
  return { name, kind };
}

export function parseResolveMenu(value: unknown): { table_token: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ["table_token"])) return null;
  if (typeof value.table_token !== "string") return null;
  const token = value.table_token.trim();
  return token.length > 0 && token.length <= 200 ? { table_token: token } : null;
}

function parseOutlet(value: unknown, patch: boolean): Dict | null {
  if (!isRecord(value)) return null;
  const allowed = ["name", "description", "address", "phone", "is_active"];
  if (!onlyKeys(value, allowed)) return null;
  if (patch && Object.keys(value).length === 0) return null;
  const out: Dict = {};
  if ("name" in value || !patch) {
    const name = requiredText(value.name, 120);
    if (!name) return null;
    out.name = name;
  }
  if ("description" in value) {
    const text = optionalText(value.description, 500);
    if (text === undefined) return null;
    out.description = text;
  }
  if ("address" in value) {
    const text = optionalText(value.address, 500);
    if (text === undefined) return null;
    out.address = text;
  }
  if ("phone" in value) {
    const text = optionalText(value.phone, 40);
    if (text === undefined) return null;
    out.phone = text;
  }
  if ("is_active" in value) {
    const active = optionalBool(value.is_active);
    if (active === undefined) return null;
    out.is_active = active;
  }
  return out;
}
export const parseOutletCreate = (value: unknown) => parseOutlet(value, false);
export const parseOutletPatch = (value: unknown) => parseOutlet(value, true);

function parseCategory(value: unknown, patch: boolean): Dict | null {
  if (!isRecord(value) || !onlyKeys(value, ["name", "is_active"])) return null;
  if (patch && Object.keys(value).length === 0) return null;
  const out: Dict = {};
  if ("name" in value || !patch) {
    const name = requiredText(value.name, 120);
    if (!name) return null;
    out.name = name;
  }
  if ("is_active" in value) {
    const active = optionalBool(value.is_active);
    if (active === undefined) return null;
    out.is_active = active;
  }
  return out;
}
export const parseCategoryCreate = (value: unknown) => parseCategory(value, false);
export const parseCategoryPatch = (value: unknown) => parseCategory(value, true);

function parseMenuItem(value: unknown, patch: boolean): Dict | null {
  if (!isRecord(value)) return null;
  const allowed = [
    "category_id", "name", "description", "price", "image_path", "is_active", "is_available",
  ];
  if (!onlyKeys(value, allowed)) return null;
  if (patch && Object.keys(value).length === 0) return null;
  const out: Dict = {};
  if ("category_id" in value || !patch) {
    if (!isUuid(value.category_id)) return null;
    out.category_id = value.category_id;
  }
  if ("name" in value || !patch) {
    const name = requiredText(value.name, 120);
    if (!name) return null;
    out.name = name;
  }
  if ("description" in value) {
    const text = optionalText(value.description, 500);
    if (text === undefined) return null;
    out.description = text;
  }
  if ("price" in value || !patch) {
    const price = optionalPrice(value.price);
    if (price === undefined) return null;
    out.price = price;
  }
  if ("image_path" in value) {
    if (value.image_path === null) {
      out.image_path = null;
    } else if (typeof value.image_path === "string") {
      const path = value.image_path.trim();
      if (!path) out.image_path = null;
      else if (path.length <= 300 && IMAGE_PATH_RE.test(path)) out.image_path = path;
      else return null;
    } else return null;
  }
  for (const key of ["is_active", "is_available"] as const) {
    if (key in value) {
      const flag = optionalBool(value[key]);
      if (flag === undefined) return null;
      out[key] = flag;
    }
  }
  return out;
}
export const parseMenuItemCreate = (value: unknown) => parseMenuItem(value, false);
export const parseMenuItemPatch = (value: unknown) => parseMenuItem(value, true);

export function parseAvailability(value: unknown): { is_available: boolean } | null {
  if (!isRecord(value) || !onlyKeys(value, ["is_available"])) return null;
  if (typeof value.is_available !== "boolean") return null;
  return { is_available: value.is_available };
}

function parseTable(value: unknown, patch: boolean): Dict | null {
  if (!isRecord(value) || !onlyKeys(value, ["label", "zone", "is_active"])) return null;
  if (patch && Object.keys(value).length === 0) return null;
  const out: Dict = {};
  if ("label" in value || !patch) {
    const label = requiredText(value.label, 60);
    if (!label) return null;
    out.label = label;
  }
  if ("zone" in value) {
    const zone = optionalText(value.zone, 60);
    if (zone === undefined) return null;
    out.zone = zone;
  }
  if ("is_active" in value) {
    const active = optionalBool(value.is_active);
    if (active === undefined) return null;
    out.is_active = active;
  }
  return out;
}
export const parseTableCreate = (value: unknown) => parseTable(value, false);
export const parseTablePatch = (value: unknown) => parseTable(value, true);

export function parseStaffCreate(
  value: unknown,
): { email: string; name: string; initial_password: string; outlet_id: string } | null {
  if (!isRecord(value)) return null;
  if (!onlyKeys(value, ["email", "name", "initial_password", "outlet_id"])) return null;
  if (typeof value.email !== "string" || typeof value.initial_password !== "string") return null;
  const email = value.email.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const name = requiredText(value.name, 120);
  if (!name) return null;
  const passwordBytes = new TextEncoder().encode(value.initial_password).length;
  if (passwordBytes < 8 || passwordBytes > 72) return null;
  if (!isUuid(value.outlet_id)) return null;
  return { email, name, initial_password: value.initial_password, outlet_id: value.outlet_id };
}

export function parseStaffPatch(value: unknown): { is_active: boolean } | null {
  if (!isRecord(value) || !onlyKeys(value, ["is_active"])) return null;
  if (typeof value.is_active !== "boolean") return null;
  return { is_active: value.is_active };
}

export const ORDER_STATUSES = ["menunggu_bayar", "lunas", "dibatalkan", "kedaluwarsa"] as const;
export const SUB_ORDER_STATUSES = ["masuk", "diproses", "siap", "selesai", "ditolak"] as const;
export const PAYMENT_METHODS = ["tunai", "qris"] as const;

export function parseDateValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1] ? value : null;
}

function parseOrderItems(value: unknown): { menu_item_id: string; qty: number }[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) return null;
  const items: { menu_item_id: string; qty: number }[] = [];
  for (const element of value) {
    if (!isRecord(element) || !onlyKeys(element, ["menu_item_id", "qty"])) return null;
    if (!isUuid(element.menu_item_id)) return null;
    if (
      typeof element.qty !== "number" || !Number.isInteger(element.qty) ||
      element.qty < 1 || element.qty > 99
    ) return null;
    items.push({ menu_item_id: element.menu_item_id, qty: element.qty });
  }
  return items;
}

function parseOrderMethod(value: unknown): "tunai" | "qris" | null {
  return value === "tunai" || value === "qris" ? value : null;
}

export function parseTableCheckout(value: unknown): {
  table_token: string;
  client_order_id: string;
  payment_method: "tunai" | "qris";
  items: { menu_item_id: string; qty: number }[];
} | null {
  if (
    !isRecord(value) ||
    !onlyKeys(value, ["table_token", "client_order_id", "payment_method", "items"])
  ) return null;
  if (typeof value.table_token !== "string") return null;
  const tableToken = value.table_token.trim();
  if (tableToken.length < 1 || tableToken.length > 200) return null;
  if (!isUuid(value.client_order_id)) return null;
  const method = parseOrderMethod(value.payment_method);
  if (!method) return null;
  const items = parseOrderItems(value.items);
  if (!items) return null;
  return {
    table_token: tableToken,
    client_order_id: value.client_order_id,
    payment_method: method,
    items,
  };
}

export function parseWalkInCheckout(value: unknown): {
  client_order_id: string;
  payment_method: "tunai" | "qris";
  items: { menu_item_id: string; qty: number }[];
} | null {
  if (
    !isRecord(value) ||
    !onlyKeys(value, ["client_order_id", "payment_method", "items"])
  ) return null;
  if (!isUuid(value.client_order_id)) return null;
  const method = parseOrderMethod(value.payment_method);
  if (!method) return null;
  const items = parseOrderItems(value.items);
  if (!items) return null;
  return {
    client_order_id: value.client_order_id,
    payment_method: method,
    items,
  };
}

export function parseMoneyInput(value: unknown, key: string): number | null {
  if (!isRecord(value) || !onlyKeys(value, [key])) return null;
  const amount = value[key];
  if (typeof amount !== "number" || !Number.isInteger(amount)) return null;
  return amount >= 0 && amount <= MAX_RUPIAH ? amount : null;
}

export function parseVoidInput(value: unknown): { reason: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ["reason"])) return null;
  if (typeof value.reason !== "string") return null;
  const reason = value.reason.trim();
  return reason.length >= 1 && reason.length <= 500 ? { reason } : null;
}

export function parseSubOrderStatus(value: unknown): { status: string; reason: string | null } | null {
  if (!isRecord(value) || !onlyKeys(value, ["status", "reason"])) return null;
  if (typeof value.status !== "string") return null;
  if (!(SUB_ORDER_STATUSES as readonly string[]).includes(value.status)) return null;
  let reason: string | null = null;
  if ("reason" in value && value.reason !== null) {
    if (typeof value.reason !== "string") return null;
    const trimmed = value.reason.trim();
    if (trimmed.length > 500) return null;
    reason = trimmed.length > 0 ? trimmed : null;
  }
  return { status: value.status, reason };
}

function encodeCursor(offset: number, filter: string): string {
  return btoa(JSON.stringify({ o: offset, f: filter }))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function parsePagination(
  url: URL,
  filter: string,
): { ok: true; limit: number; offset: number } | { ok: false } {
  let limit = 25;
  const rawLimit = url.searchParams.get("limit");
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) return { ok: false };
    limit = Number(rawLimit);
    if (limit < 1 || limit > 100) return { ok: false };
  }
  let offset = 0;
  const rawCursor = url.searchParams.get("cursor");
  if (rawCursor !== null) {
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(rawCursor)) return { ok: false };
      const padded = rawCursor.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - (rawCursor.length % 4)) % 4);
      const parsed = JSON.parse(atob(padded)) as { o?: unknown; f?: unknown };
      if (
        !isRecord(parsed) || parsed.f !== filter ||
        typeof parsed.o !== "number" || !Number.isInteger(parsed.o) ||
        parsed.o < 0 || parsed.o > 10_000_000
      ) return { ok: false };
      offset = parsed.o;
    } catch {
      return { ok: false };
    }
  }
  return { ok: true, limit, offset };
}

export function pageOffset(limit: number, offset: number, filter: string): string | null {
  return encodeCursor(offset + limit, filter);
}
