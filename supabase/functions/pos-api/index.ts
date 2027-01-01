import { createHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL");
const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
const apiKey = keys.default ?? Deno.env.get("SUPABASE_ANON_KEY");
if (!url || !apiKey) throw new Error("Konfigurasi Supabase belum lengkap.");

const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
const serviceKey: string | undefined = secretKeys.default ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? undefined;

const origins = Deno.env.get("POS_ALLOWED_ORIGINS") ??
  "http://localhost:5173,http://127.0.0.1:5173";

Deno.serve(createHandler({
  restUrl: `${url}/rest/v1`,
  authUrl: `${url}/auth/v1`,
  apiKey,
  serviceKey,
  storagePublicUrl: `${url}/storage/v1/object/public/menu-images`,
  origins: origins.split(",").map((origin) => origin.trim()).filter(Boolean),
  getSecret: (name) => Deno.env.get(name),
}));
