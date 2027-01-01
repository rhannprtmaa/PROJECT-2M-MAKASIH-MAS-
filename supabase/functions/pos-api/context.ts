export interface Config {
  restUrl: string;
  apiKey: string;
  origins: string[];
  authUrl?: string;
  serviceKey?: string;
  storagePublicUrl?: string;
  getSecret?: (name: string) => string | undefined;
  midtransBaseUrl?: string;
  midtransPublicBaseUrl?: string;
  midtransTimeoutMs?: number;
}

export const errors = {
  VALIDATION_ERROR: [400, "Periksa data yang dikirim."],
  UNAUTHENTICATED: [401, "Login diperlukan atau sesi sudah kedaluwarsa."],
  FORBIDDEN: [403, "Akses tidak diizinkan."],
  NOT_FOUND: [404, "Data tidak ditemukan."],
  TABLE_NOT_FOUND: [404, "Meja tidak ditemukan atau token tidak berlaku."],
  ORDER_NOT_FOUND: [404, "Pesanan tidak ditemukan."],
  METHOD_NOT_ALLOWED: [405, "Metode HTTP tidak diizinkan."],
  ALREADY_EXISTS: [409, "Data dengan nilai yang sama sudah ada."],
  IDEMPOTENCY_CONFLICT: [409, "Akun sudah terhubung ke bisnis dengan data berbeda."],
  ITEM_UNAVAILABLE: [409, "Salah satu menu sudah tidak tersedia."],
  PAYMENT_METHOD_UNAVAILABLE: [409, "Metode pembayaran tidak tersedia."],
  SHIFT_REQUIRED: [409, "Buka shift terlebih dahulu."],
  SHIFT_ALREADY_OPEN: [409, "Shift masih terbuka."],
  INVALID_STATUS_TRANSITION: [409, "Perubahan status tidak diizinkan."],
  PAYLOAD_TOO_LARGE: [413, "Ukuran permintaan terlalu besar."],
  RATE_LIMITED: [429, "Terlalu banyak permintaan. Coba lagi nanti."],
  SERVICE_UNAVAILABLE: [503, "Layanan belum dapat diakses. Silakan coba lagi."],
} as const;

export type ErrorCode = keyof typeof errors;

export type Failure = { ok: false; code: ErrorCode; message?: string };
export type RpcResult = { ok: true; data: unknown } | Failure;
export type AdminResult =
  | { ok: true; status: number; data: unknown }
  | { ok: false; status?: number; unavailable?: boolean };

export type JsonRead =
  | { ok: true; value: unknown }
  | { ok: false; code: ErrorCode };

export interface RequestContext {
  config: Config;
  request: typeof fetch;
  headers: Headers;
  url: URL;
  authorization: string | null;
  fail: (code: ErrorCode, message?: string) => Response;
  json: (data: unknown, status?: number) => Response;
  readJson: (maxBytes?: number) => Promise<JsonRead>;
  rpc: (name: string, args: Record<string, unknown>, withAuth?: boolean) => Promise<RpcResult>;
  rpcService: (name: string, args: Record<string, unknown>) => Promise<RpcResult>;
  admin: (method: string, path: string, body?: unknown) => Promise<AdminResult>;
  imageUrl: (path: string | null | undefined) => string | null;
}

export type RouteHandler = (
  ctx: RequestContext,
  match: RegExpMatchArray,
) => Response | Promise<Response>;

export interface Route {
  pattern: RegExp;
  methods: Partial<Record<string, RouteHandler>>;
  public?: boolean;
}
