// Turns a sign-in link into an account, or sets a new password for someone
// who already has one. The join page posts { code, password } plus name and
// email for a new person, then signs in with the email this returns.
//
// Deploy with --no-verify-jwt. The person has no session yet; the link code
// is what proves they were invited.

const BASE = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const HEADERS = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};

const GONE = "This link was already used or has run out. Ask for a new one.";
const OFF = "Your access is turned off. Ask an admin to turn it back on.";
const TAKEN = "That email already has an account here. Ask an admin for a new sign-in link instead.";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Refused extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const res = await fetch(`${BASE}/rest/v1/rpc/${fn}`, { method: "POST", headers: HEADERS, body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${fn} failed: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function users(method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/auth/v1/admin/users${path}`, {
    method, headers: HEADERS, body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (res.ok) return out;

  // Supabase Auth answers 422 for both a taken email and a weak password.

  const code = out.error_code ?? "";
  const msg = out.msg ?? out.message ?? "";
  if (code === "email_exists" || /already (been )?registered/i.test(msg)) throw new Refused(409, TAKEN);
  if (code === "weak_password") throw new Refused(400, msg || "Pick a longer password.");
  throw new Error(`auth ${method} ${path} failed: ${res.status} ${JSON.stringify(out)}`);
}

Deno.serve(async req => {
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "POST only." });

  const body = await req.json().catch(() => null) ?? {};
  const code = String(body.code ?? "");
  const password = String(body.password ?? "");
  if (!/^[a-f0-9]{64}$/.test(code)) return reply(400, { error: GONE });
  if (password.length < 8) return reply(400, { error: "Use at least 8 characters." });
  if (new TextEncoder().encode(password).length > 72) return reply(400, { error: "That password is too long." });

  const inv = await rpc("take_invite", { p_code: code }).catch(e => { console.error(e); return undefined; });
  if (inv === undefined) return reply(500, { error: "Something went wrong. Try the link again." });
  if (!inv) return reply(403, { error: GONE });

  try {

    // A new link for someone who already has an account.

    if (inv.person_id) {
      if (!inv.active) throw new Refused(403, OFF);
      await users("PUT", `/${inv.person_id}`, { password });
      await rpc("end_sessions", { p_user: inv.person_id, p_code: code });
      return reply(200, { email: inv.email });
    }

    // A new person.

    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!name || name.length > 60) throw new Refused(400, "Type your name, 60 letters at most.");
    if (!EMAIL.test(email)) throw new Refused(400, "That email doesn't look right.");

    const user = await users("POST", "", { email, password, email_confirm: true, user_metadata: { name } });
    try {
      await rpc("add_person", { p_id: user.id, p_name: name, p_email: email, p_code: code });
    } catch (e) {
      await users("DELETE", `/${user.id}`).catch(() => {});
      throw e;
    }
    return reply(200, { email });

  } catch (e) {
    await rpc("release_invite", { p_code: code }).catch(() => {});
    if (e instanceof Refused) return reply(e.status, { error: e.message });
    console.error(e);
    return reply(500, { error: "Something went wrong. Try the link again." });
  }
});
