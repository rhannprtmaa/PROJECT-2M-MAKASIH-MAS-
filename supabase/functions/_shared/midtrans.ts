// Shared Midtrans Core API helpers used by pos-api, midtrans-webhook, and
// reconcile-qris. This file never stores provider secrets; callers resolve the
// environment variable named in payment_connections.secret_ref.

export type RecordValue = Record<string, unknown>;

export interface PaymentContext {
  payment_id: string;
  order_id: string;
  business_id: string;
  provider: string;
  environment: string;
  merchant_id: string;
  secret_ref: string;
  provider_ref: string;
  amount: number;
  status: string;
  transaction_id: string | null;
  qr_image_url: string | null;
  expires_at: string | null;
  cancel_requested_at: string | null;
  cancel_reason: string | null;
  reconcile_attempts: number;
  order_status: string;
}

export interface GatewayConfigSource {
  getSecret?: (name: string) => string | undefined;
  midtransBaseUrl?: string;
  midtransPublicBaseUrl?: string;
  midtransTimeoutMs?: number;
  request?: typeof fetch;
}

export interface Gateway {
  environment: "sandbox" | "production";
  baseUrl: string;
  publicBaseUrl: string;
  serverKey: string;
  request: typeof fetch;
  timeoutMs: number;
}

export type GatewayResult =
  | { kind: "response"; status: number; body: unknown }
  | { kind: "timeout" }
  | { kind: "network_error" };

export const MIDTRANS_BASES: Record<"sandbox" | "production", string> = {
  sandbox: "https://api.sandbox.midtrans.com",
  production: "https://api.midtrans.com",
};

export const SUPPORTED_QRIS_STATUSES = [
  "pending",
  "settlement",
  "expire",
  "cancel",
  "deny",
  "failure",
] as const;

export type QrisProviderStatus = typeof SUPPORTED_QRIS_STATUSES[number];

const STATUS_SET = new Set<string>(SUPPORTED_QRIS_STATUSES);
const TX_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const HTTPS_URL_RE = /^https:\/\/[^\s]+$/;

export function isRecord(value: unknown): value is RecordValue {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function parsePaymentContext(value: unknown): PaymentContext | null {
  if (!isRecord(value)) return null;
  const required = [
    "payment_id",
    "order_id",
    "business_id",
    "provider",
    "environment",
    "merchant_id",
    "secret_ref",
    "provider_ref",
    "status",
    "order_status",
  ];
  for (const key of required) {
    if (typeof value[key] !== "string") return null;
  }
  if (
    typeof value.amount !== "number" || !Number.isSafeInteger(value.amount) || value.amount < 0 ||
    typeof value.reconcile_attempts !== "number" || !Number.isInteger(value.reconcile_attempts) ||
    value.reconcile_attempts < 0
  ) return null;
  for (
    const key of [
      "transaction_id",
      "qr_image_url",
      "expires_at",
      "cancel_requested_at",
      "cancel_reason",
    ]
  ) {
    if (value[key] !== null && typeof value[key] !== "string") return null;
  }
  return {
    payment_id: value.payment_id as string,
    order_id: value.order_id as string,
    business_id: value.business_id as string,
    provider: value.provider as string,
    environment: value.environment as string,
    merchant_id: value.merchant_id as string,
    secret_ref: value.secret_ref as string,
    provider_ref: value.provider_ref as string,
    amount: value.amount,
    status: value.status as string,
    transaction_id: optionalString(value.transaction_id),
    qr_image_url: optionalString(value.qr_image_url),
    expires_at: optionalString(value.expires_at),
    cancel_requested_at: optionalString(value.cancel_requested_at),
    cancel_reason: optionalString(value.cancel_reason),
    reconcile_attempts: value.reconcile_attempts,
    order_status: value.order_status as string,
  };
}

export function resolveGateway(
  context: PaymentContext,
  config: GatewayConfigSource,
): Gateway | null {
  if (context.provider !== "midtrans") return null;
  if (context.environment !== "sandbox" && context.environment !== "production") return null;
  const secret = config.getSecret?.(context.secret_ref)?.trim();
  if (!secret) return null;
  const environment = context.environment;
  const defaultBase = MIDTRANS_BASES[environment];
  const baseUrl = (config.midtransBaseUrl ?? defaultBase).replace(/\/+$/, "");
  let publicBaseUrl = config.midtransPublicBaseUrl?.replace(/\/+$/, "");
  if (!publicBaseUrl) {
    publicBaseUrl = config.midtransBaseUrl?.startsWith("https://")
      ? config.midtransBaseUrl.replace(/\/+$/, "")
      : defaultBase;
  }
  const timeoutMs = config.midtransTimeoutMs ?? 10000;
  return {
    environment,
    baseUrl,
    publicBaseUrl,
    serverKey: secret,
    request: config.request ?? globalThis.fetch,
    timeoutMs,
  };
}

function basicAuth(serverKey: string): string {
  return `Basic ${btoa(`${serverKey}:`)}`;
}

async function gatewayCall(
  gateway: Gateway,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<GatewayResult> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: basicAuth(gateway.serverKey),
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const response = await gateway.request(`${gateway.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(gateway.timeoutMs),
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    return { kind: "response", status: response.status, body: parsed };
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
    return name === "TimeoutError" || name === "AbortError"
      ? { kind: "timeout" }
      : { kind: "network_error" };
  }
}

export function chargeQris(
  gateway: Gateway,
  context: PaymentContext,
): Promise<GatewayResult> {
  return gatewayCall(gateway, "POST", "/v2/charge", {
    payment_type: "qris",
    transaction_details: {
      order_id: context.provider_ref,
      gross_amount: context.amount,
    },
    qris: { acquirer: "gopay" },
    custom_expiry: { expiry_duration: 10, unit: "minute" },
  });
}

export function getQrisStatus(
  gateway: Gateway,
  providerRef: string,
): Promise<GatewayResult> {
  return gatewayCall(gateway, "GET", `/v2/${encodeURIComponent(providerRef)}/status`);
}

export function cancelQris(
  gateway: Gateway,
  providerRef: string,
): Promise<GatewayResult> {
  return gatewayCall(gateway, "POST", `/v2/${encodeURIComponent(providerRef)}/cancel`);
}

export function normalizeStatus(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isSupportedStatus(value: string): value is QrisProviderStatus {
  return STATUS_SET.has(value);
}

export function parseGrossAmount(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value !== "string") return null;
  const match = /^([0-9]{1,16})(?:\.0+)?$/.exec(value.trim());
  if (!match) return null;
  const amount = BigInt(match[1]);
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(amount);
}

export function parseMidtransTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?$/.exec(text);
  if (match) {
    const fraction = match[7] ? `.${match[7]}` : "";
    const date = new Date(
      `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}${fraction}+07:00`,
    );
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

export function qrUrlFromPayload(
  body: unknown,
  publicBaseUrl: string,
  transactionId: string | null,
): string | null {
  if (isRecord(body) && Array.isArray(body.actions)) {
    let preferred: string | null = null;
    let legacy: string | null = null;
    for (const action of body.actions) {
      if (!isRecord(action)) continue;
      const name = action.name;
      const url = action.url;
      const method = typeof action.method === "string" ? action.method.toUpperCase() : "GET";
      if (typeof name !== "string" || typeof url !== "string" || method !== "GET") continue;
      if (url.length > 2048 || !HTTPS_URL_RE.test(url)) continue;
      if (name === "generate-qr-code-v2") preferred ??= url;
      if (name === "generate-qr-code") legacy ??= url;
    }
    if (preferred) return preferred;
    if (legacy) return legacy;
  }
  if (transactionId && TX_ID_RE.test(transactionId)) {
    const url = `${publicBaseUrl}/v2/qris/${encodeURIComponent(transactionId)}/qr-code`;
    if (url.length <= 2048 && HTTPS_URL_RE.test(url)) return url;
  }
  return null;
}

export function toHex(bytes: Uint8Array): string {
  let output = "";
  for (const byte of bytes) output += byte.toString(16).padStart(2, "0");
  return output;
}

export function timingSafeEqualText(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index++) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return diff === 0;
}

export async function computeNotificationSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  signatureSecret: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(`${orderId}${statusCode}${grossAmount}${signatureSecret}`);
  const digest = await crypto.subtle.digest("SHA-512", bytes);
  return toHex(new Uint8Array(digest));
}

export interface StatusObservation {
  source: "charge" | "webhook" | "reconcile" | "cancel";
  provider_status: QrisProviderStatus;
  transaction_id?: string | null;
  qr_image_url?: string | null;
  expires_at?: string | null;
}

export interface StatusExtraction {
  ok: true;
  status: QrisProviderStatus;
  transactionId: string;
  expiresAt: string | null;
  qrUrl: string | null;
  observation: StatusObservation;
}

export type StatusExtractionFailure =
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "mismatch" | "invalid" };

export function extractStatusObservation(
  context: PaymentContext,
  body: unknown,
  gateway: Gateway,
  source: "charge" | "webhook" | "reconcile" | "cancel",
): StatusExtraction | StatusExtractionFailure {
  if (!isRecord(body)) return { ok: false, reason: "invalid" };
  if (typeof body.order_id !== "string" || body.order_id !== context.provider_ref) {
    return { ok: false, reason: "mismatch" };
  }
  if (normalizeStatus(body.payment_type) !== "qris") {
    return { ok: false, reason: "mismatch" };
  }
  const amount = parseGrossAmount(body.gross_amount);
  if (amount === null || amount !== context.amount) {
    return { ok: false, reason: "mismatch" };
  }
  if (body.currency !== undefined && body.currency !== null) {
    if (typeof body.currency !== "string" || body.currency.trim().toUpperCase() !== "IDR") {
      return { ok: false, reason: "mismatch" };
    }
  }
  if (typeof body.merchant_id !== "string" || body.merchant_id !== context.merchant_id) {
    return { ok: false, reason: "mismatch" };
  }
  const status = normalizeStatus(body.transaction_status);
  if (!isSupportedStatus(status)) return { ok: false, reason: "invalid" };
  if (typeof body.transaction_id !== "string" || !TX_ID_RE.test(body.transaction_id)) {
    return { ok: false, reason: "invalid" };
  }
  const transactionId = body.transaction_id;
  if (context.transaction_id !== null && context.transaction_id !== transactionId) {
    return { ok: false, reason: "mismatch" };
  }
  const expiresAt = parseMidtransTime(body.expiry_time);
  const qrUrl = status === "pending"
    ? qrUrlFromPayload(body, gateway.publicBaseUrl, transactionId)
    : null;
  const observation: StatusObservation = {
    source,
    provider_status: status,
    transaction_id: transactionId,
  };
  if (expiresAt) observation.expires_at = expiresAt;
  if (qrUrl) observation.qr_image_url = qrUrl;
  return { ok: true, status, transactionId, expiresAt, qrUrl, observation };
}

export function classifyStatusResult(
  result: GatewayResult,
  context: PaymentContext,
  gateway: Gateway,
  source: "charge" | "webhook" | "reconcile" | "cancel",
):
  | { kind: "ok"; extraction: StatusExtraction }
  | { kind: "not_found" }
  | { kind: "mismatch" }
  | { kind: "invalid" }
  | { kind: "timeout" }
  | { kind: "gateway_error" } {
  if (result.kind === "timeout") return { kind: "timeout" };
  if (result.kind === "network_error") return { kind: "gateway_error" };
  if (result.status === 404) return { kind: "not_found" };
  if (result.status < 200 || result.status >= 300) return { kind: "gateway_error" };
  if (!isRecord(result.body)) return { kind: "invalid" };
  if (result.body.status_code === "404") return { kind: "not_found" };
  const extraction = extractStatusObservation(context, result.body, gateway, source);
  if (!extraction.ok) {
    return { kind: extraction.reason === "mismatch" ? "mismatch" : "invalid" };
  }
  return { kind: "ok", extraction };
}

export interface NotificationValidation {
  ok: true;
  transactionStatus: string;
  transactionId: string | null;
}

export type NotificationFailure = { ok: false; status: 400 | 401; reason: string };

export async function validateNotification(
  raw: unknown,
  context: PaymentContext,
  signatureSecret: string,
): Promise<NotificationValidation | NotificationFailure> {
  if (!isRecord(raw)) return { ok: false, status: 400, reason: "malformed" };
  const orderId = raw.order_id;
  const statusCode = raw.status_code;
  const grossAmount = raw.gross_amount;
  const signatureKey = raw.signature_key;
  if (
    typeof orderId !== "string" || !orderId ||
    typeof statusCode !== "string" || !statusCode ||
    (typeof grossAmount !== "string" && typeof grossAmount !== "number") ||
    typeof signatureKey !== "string" || !/^[0-9a-fA-F]{128}$/.test(signatureKey)
  ) {
    return { ok: false, status: 400, reason: "fields" };
  }
  const grossText = String(grossAmount);
  const expected = await computeNotificationSignature(orderId, statusCode, grossText, signatureSecret);
  if (!timingSafeEqualText(expected, signatureKey.toLowerCase())) {
    return { ok: false, status: 401, reason: "signature" };
  }
  if (orderId !== context.provider_ref) return { ok: false, status: 400, reason: "reference" };
  if (normalizeStatus(raw.payment_type) !== "qris") {
    return { ok: false, status: 400, reason: "method" };
  }
  if (typeof raw.merchant_id !== "string" || raw.merchant_id !== context.merchant_id) {
    return { ok: false, status: 400, reason: "merchant" };
  }
  if (raw.currency !== undefined && raw.currency !== null) {
    if (typeof raw.currency !== "string" || raw.currency.trim().toUpperCase() !== "IDR") {
      return { ok: false, status: 400, reason: "currency" };
    }
  }
  const amount = parseGrossAmount(grossAmount);
  if (amount === null || amount !== context.amount) {
    return { ok: false, status: 400, reason: "amount" };
  }
  if (typeof raw.transaction_status !== "string" || !raw.transaction_status.trim()) {
    return { ok: false, status: 400, reason: "status" };
  }
  let transactionId: string | null = null;
  if (raw.transaction_id !== undefined && raw.transaction_id !== null) {
    if (typeof raw.transaction_id !== "string" || !TX_ID_RE.test(raw.transaction_id)) {
      return { ok: false, status: 400, reason: "transaction_id" };
    }
    transactionId = raw.transaction_id;
    if (context.transaction_id !== null && context.transaction_id !== transactionId) {
      return { ok: false, status: 400, reason: "transaction_id" };
    }
  }
  return {
    ok: true,
    transactionStatus: raw.transaction_status.trim().toLowerCase(),
    transactionId,
  };
}

export function validateChargeBody(
  body: unknown,
  context: PaymentContext,
): { ok: true; status: QrisProviderStatus; transactionId: string; rawStatus: string } | {
  ok: false;
} {
  if (!isRecord(body)) return { ok: false };
  if (typeof body.order_id !== "string" || body.order_id !== context.provider_ref) {
    return { ok: false };
  }
  if (normalizeStatus(body.payment_type) !== "qris") return { ok: false };
  const amount = parseGrossAmount(body.gross_amount);
  if (amount === null || amount !== context.amount) return { ok: false };
  if (body.currency !== undefined && body.currency !== null) {
    if (typeof body.currency !== "string" || body.currency.trim().toUpperCase() !== "IDR") {
      return { ok: false };
    }
  }
  if (body.merchant_id !== undefined && body.merchant_id !== null) {
    if (typeof body.merchant_id !== "string" || body.merchant_id !== context.merchant_id) {
      return { ok: false };
    }
  }
  const status = normalizeStatus(body.transaction_status);
  if (!isSupportedStatus(status)) return { ok: false };
  if (typeof body.transaction_id !== "string" || !TX_ID_RE.test(body.transaction_id)) {
    return { ok: false };
  }
  if (context.transaction_id !== null && context.transaction_id !== body.transaction_id) {
    return { ok: false };
  }
  return { ok: true, status, transactionId: body.transaction_id, rawStatus: status };
}

export function chargeObservation(
  context: PaymentContext,
  body: unknown,
  gateway: Gateway,
  status: QrisProviderStatus,
  transactionId: string,
  source: "charge" | "reconcile",
): StatusObservation {
  const observation: StatusObservation = {
    source,
    provider_status: status,
    transaction_id: transactionId,
  };
  if (status === "pending") {
    const expiresAt = isRecord(body) ? parseMidtransTime(body.expiry_time) : null;
    if (expiresAt) observation.expires_at = expiresAt;
    const qrUrl = qrUrlFromPayload(body, gateway.publicBaseUrl, transactionId) ??
      (context.qr_image_url ?? null);
    if (qrUrl) observation.qr_image_url = qrUrl;
  }
  return observation;
}

export function statusResponseHasErrorStatus(status: number, body: unknown): boolean {
  if (status >= 400) return true;
  if (!isRecord(body)) return false;
  if (typeof body.status_code === "string" && /^4\d\d$/.test(body.status_code)) {
    return body.status_code !== "404";
  }
  return false;
}

export function validateCancelBody(
  body: unknown,
  context: PaymentContext,
): { ok: true; status: QrisProviderStatus; transactionId: string | null; observation: StatusObservation } | {
  ok: false;
} {
  if (!isRecord(body)) return { ok: false };
  if (typeof body.order_id !== "string" || body.order_id !== context.provider_ref) {
    return { ok: false };
  }
  const status = normalizeStatus(body.transaction_status);
  if (!isSupportedStatus(status)) return { ok: false };
  if (body.gross_amount !== undefined && body.gross_amount !== null) {
    const amount = parseGrossAmount(body.gross_amount);
    if (amount === null || amount !== context.amount) return { ok: false };
  }
  if (body.currency !== undefined && body.currency !== null) {
    if (typeof body.currency !== "string" || body.currency.trim().toUpperCase() !== "IDR") {
      return { ok: false };
    }
  }
  if (body.payment_type !== undefined && body.payment_type !== null) {
    if (normalizeStatus(body.payment_type) !== "qris") return { ok: false };
  }
  if (body.merchant_id !== undefined && body.merchant_id !== null) {
    if (typeof body.merchant_id !== "string" || body.merchant_id !== context.merchant_id) {
      return { ok: false };
    }
  }
  let transactionId: string | null = null;
  if (body.transaction_id !== undefined && body.transaction_id !== null) {
    if (typeof body.transaction_id !== "string" || !TX_ID_RE.test(body.transaction_id)) {
      return { ok: false };
    }
    transactionId = body.transaction_id;
    if (context.transaction_id !== null && context.transaction_id !== transactionId) {
      return { ok: false };
    }
  }
  const observation: StatusObservation = {
    source: "cancel",
    provider_status: status,
    transaction_id: transactionId,
  };
  const expiresAt = parseMidtransTime(body.expiry_time);
  if (expiresAt) observation.expires_at = expiresAt;
  return { ok: true, status, transactionId, observation };
}
