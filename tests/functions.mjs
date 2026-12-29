// Type-checks the claim function, then runs it in Deno against a fake
// database and auth API and checks what it sends and answers.
//
// node functions.mjs <repo root>

import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";

const ROOT = process.argv[2];

// Deno.serve() listens on 8000 when run outside Supabase.

try { await fetch("http://127.0.0.1:8000/"); console.log("Port 8000 is busy. Stop whatever is on it first."); process.exit(2); } catch {}

const env = { ...process.env, DENO_NO_PACKAGE_JSON: "1" };
const DENO = ["-y", "--prefer-offline", "deno@2.9.6"];
const FN = `${ROOT}/supabase/functions/claim/index.ts`;
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

const check = spawnSync("npx", [...DENO, "check", FN], { env, encoding: "utf8" });
ok(check.status === 0, "claim type-checks");
if (check.status !== 0) console.log(check.stderr.replace(/\x1b\[[0-9;]*m/g, ""));


// ── fake database and auth API ──────────────────────────────────────────────

const CODE = "a".repeat(64);
const PERSON = "11111111-2222-3333-4444-555555555555";
const NEWID = "99999999-8888-7777-6666-555555555555";
let world, calls;

const reset = take => {
  calls = [];
  world = { take, addPersonFails: false, authCreate: { status: 200, body: { id: NEWID } } };
};

const api = createServer((req, res) => {
  let raw = "";
  req.on("data", d => (raw += d));
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : null;
    calls.push({ method: req.method, url: req.url, key: req.headers.apikey, body });
    const send = (status, out) => { res.statusCode = status; res.end(out === undefined ? "" : JSON.stringify(out)); };
    if (req.url === "/rest/v1/rpc/take_invite") return send(200, world.take);
    if (req.url === "/rest/v1/rpc/add_person") return world.addPersonFails ? send(500, { message: "boom" }) : send(204);
    if (req.url.startsWith("/rest/v1/rpc/")) return send(204);
    if (req.url === "/auth/v1/admin/users" && req.method === "POST") return send(world.authCreate.status, world.authCreate.body);
    if (req.url.startsWith("/auth/v1/admin/users/")) return send(200, { id: req.url.split("/").pop() });
    send(404, {});
  });
});
await new Promise(r => api.listen(0, "127.0.0.1", r));

const fn = spawn("npx", [...DENO, "run", "--allow-net", "--allow-env", FN], {
  env: { ...env, SUPABASE_URL: `http://127.0.0.1:${api.address().port}`, SUPABASE_SERVICE_ROLE_KEY: "service-key" },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
let log = "";
fn.stdout.on("data", d => (log += d));
fn.stderr.on("data", d => (log += d));
const stop = () => { try { process.kill(-fn.pid); } catch {} api.close(); };

for (let i = 0; i < 120; i++) {
  try { await fetch("http://127.0.0.1:8000/", { method: "OPTIONS" }); break; } catch { await new Promise(r => setTimeout(r, 500)); }
}

const post = async body => {
  const res = await fetch("http://127.0.0.1:8000/", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  return { status: res.status, body: await res.json() };
};
const called = path => calls.filter(c => c.url === path);


// ── cases ───────────────────────────────────────────────────────────────────

try {
  const pre = await fetch("http://127.0.0.1:8000/", { method: "OPTIONS" });
  ok(pre.status === 204 && pre.headers.get("access-control-allow-origin") === "*", "answers the browser's preflight");

  reset(null);
  let r = await post({ code: "nope", password: "longenough" });
  ok(r.status === 400 && calls.length === 0, "a malformed code is refused before touching the database");

  r = await post({ code: CODE, password: "short" });
  ok(r.status === 400 && /8 characters/.test(r.body.error) && calls.length === 0, "a short password is refused first");

  r = await post({ code: CODE, password: "longenough" });
  ok(r.status === 403 && /already used/.test(r.body.error), "a used or expired link says so");

  reset({ role: "volunteer", person_id: null });
  r = await post({ code: CODE, password: "longenough", name: " Ann ", email: " Ann@Example.com " });
  const made = called("/auth/v1/admin/users")[0];
  ok(r.status === 200 && r.body.email === "ann@example.com", "a new person gets an account and their email back");
  ok(made?.body?.email_confirm === true && made?.body?.password === "longenough" && made?.key === "service-key", "the account is created confirmed, with their password, as the service role");
  ok(JSON.stringify(called("/rest/v1/rpc/add_person")[0]?.body) === JSON.stringify({ p_id: NEWID, p_name: "Ann", p_email: "ann@example.com", p_code: CODE }), "the person row gets the new id, trimmed name and email");
  ok(called("/rest/v1/rpc/release_invite").length === 0, "a good claim keeps the link used");

  reset({ role: "volunteer", person_id: null });
  r = await post({ code: CODE, password: "longenough", name: "Ann", email: "not-an-email" });
  ok(r.status === 400 && called("/rest/v1/rpc/release_invite").length === 1 && called("/auth/v1/admin/users").length === 0, "a bad email gives the link back and makes no account");

  reset({ role: "volunteer", person_id: null });
  world.authCreate = { status: 422, body: { error_code: "email_exists", msg: "A user with this email address has already been registered" } };
  r = await post({ code: CODE, password: "longenough", name: "Ann", email: "ann@example.com" });
  ok(r.status === 409 && /new sign-in link/.test(r.body.error) && called("/rest/v1/rpc/release_invite").length === 1, "a taken email points to a new link and gives this one back");

  reset({ role: "volunteer", person_id: null });
  world.addPersonFails = true;
  r = await post({ code: CODE, password: "longenough", name: "Ann", email: "ann@example.com" });
  ok(r.status === 500 && calls.some(c => c.method === "DELETE" && c.url === `/auth/v1/admin/users/${NEWID}`) && called("/rest/v1/rpc/release_invite").length === 1,
    "if the person row fails, the account is removed and the link given back");

  reset({ role: null, person_id: PERSON, email: "ann@example.com", active: true });
  r = await post({ code: CODE, password: "newpassword" });
  const put = calls.find(c => c.method === "PUT");
  ok(r.status === 200 && r.body.email === "ann@example.com", "a new link for someone existing returns their email");
  ok(put?.url === `/auth/v1/admin/users/${PERSON}` && put?.body?.password === "newpassword", "it sets their new password");
  ok(JSON.stringify(called("/rest/v1/rpc/end_sessions")[0]?.body) === JSON.stringify({ p_user: PERSON, p_code: CODE }), "it signs them out of their old devices");
  ok(called("/auth/v1/admin/users").length === 0, "it makes no second account");

  reset({ role: null, person_id: PERSON, email: "ann@example.com", active: false });
  r = await post({ code: CODE, password: "newpassword" });
  ok(r.status === 403 && /turned off/.test(r.body.error) && !calls.some(c => c.method === "PUT"), "a turned-off person cannot set a password");
} finally {
  stop();
}

if (fails && log) console.log(log);
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
