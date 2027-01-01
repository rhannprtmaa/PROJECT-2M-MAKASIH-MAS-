import { createReconcileHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL");
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
const serviceKey: string | undefined = secretKeys.default ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceKey) throw new Error("Konfigurasi Supabase belum lengkap.");

Deno.serve(createReconcileHandler({
  restUrl: `${url}/rest/v1`,
  serviceKey,
  getSecret: (name) => Deno.env.get(name),
}));
