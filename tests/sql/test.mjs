// Runs a migration in PGlite against a stand-in auth schema and checks the
// row rules and the claim steps.
//
// node test.mjs <migration.sql>

import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const db = new PGlite();
const die = e => { console.log("ERROR:", e.message); process.exit(2); };
process.on("unhandledRejection", die);
process.on("uncaughtException", die);
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const q = async (sql, params) => (await db.query(sql, params)).rows;
const err = async (sql, params) => { try { await q(sql, params); return null; } catch (e) { return e.message; } };

const as = async (role, uid = "") => {
  await db.exec(`reset role`);
  await db.exec(`set test.uid = '${uid}'`);
  if (role) await db.exec(`set role ${role}`);
};

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
  create table auth.sessions (id serial primary key, user_id uuid references auth.users (id));
  grant usage on schema public to anon, authenticated, service_role;
  alter role service_role bypassrls;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`);
await db.exec(readFileSync(process.argv[2], "utf8"));
ok(true, "migration applies");

const user = async email => (await q(`insert into auth.users (email) values ($1) returning id`, [email]))[0].id;
const take = async code => (await q(`select take_invite($1) as t`, [code]))[0].t;


// ── first admin ─────────────────────────────────────────────────────────────

const first = (await q(`select code from invites where label = 'first admin' and claimed_at is null`))[0]?.code;
ok(/^[a-f0-9]{64}$/.test(first ?? ""), "migration leaves one first-admin link, 64 hex chars");

await as("anon");
const info = (await q(`select invite_info($1) as i`, [first]))[0].i;
ok(info?.kind === "new" && info?.role === "admin", "the join page can read what a live link is for");
ok((await q(`select invite_info('nope') as i`))[0].i === null, "a wrong code reads as nothing");
ok(/permission denied/.test(await err(`select take_invite($1)`, [first]) ?? ""), "anon cannot take a link");
ok(/permission denied/.test(await err(`select * from people`) ?? ""), "anon cannot read people");
ok(/permission denied/.test(await err(`select * from invites`) ?? ""), "anon cannot read links");

await as("service_role");
const t1 = await take(first);
ok(t1?.role === "admin" && t1?.person_id === null, "service role takes the first-admin link");
ok((await take(first)) === null, "the same link cannot be taken twice");
await as("anon");
ok((await q(`select invite_info($1) as i`, [first]))[0].i === null, "a taken link reads as nothing");

await as("");
const daniel = await user("daniel@example.com");
await as("service_role");
await q(`select add_person($1, ' Daniel ', ' Daniel@Example.com ', $2)`, [daniel, first]);
const d = (await q(`select * from people where id = $1`, [daniel]))[0];
ok(d?.role === "admin" && d?.name === "Daniel" && d?.email === "daniel@example.com", "add_person uses the link's role and tidies name and email");
ok(/invite not taken/.test(await err(`select add_person($1, 'x', 'x@x', $2)`, [daniel, first]) ?? ""), "a link adds one person only");


// ── admin invites a volunteer and an admin ──────────────────────────────────

await as("authenticated", daniel);
ok((await q(`select is_admin() as a`))[0].a === true, "Daniel is an admin");
const vcode = (await q(`select make_invite('volunteer', '  Ann  ') as c`))[0].c;
const acode = (await q(`select make_invite('admin', 'Elizabeth') as c`))[0].c;
const open = await q(`select code, label, role from invites where claimed_at is null and expires_at > now() order by created_at`);
ok(open.length === 2 && open[0].label === "Ann", "admins see open links with trimmed labels");

await as("service_role");
await take(vcode);
await as("");
const ann = await user("ann@example.com");
await as("service_role");
await q(`select add_person($1, 'Ann', 'ann@example.com', $2)`, [ann, vcode]);
await take(acode);
await as("");
const eliz = await user("elizabeth@example.com");
await as("service_role");
await q(`select add_person($1, 'Elizabeth', 'elizabeth@example.com', $2)`, [eliz, acode]);
ok((await q(`select invited_by from people where id = $1`, [ann]))[0].invited_by === daniel, "invited_by records who made the link");


// ── what a volunteer can do ─────────────────────────────────────────────────

await as("authenticated", ann);
ok((await q(`select count(*)::int as n from people`))[0].n === 3, "a volunteer sees the crew list");
ok((await q(`select count(*)::int as n from invites`))[0].n === 0, "a volunteer sees no links");
ok(/admins/.test(await err(`select make_invite('admin')`) ?? ""), "a volunteer cannot invite");
ok(/admins/.test(await err(`select make_link($1)`, [ann]) ?? ""), "a volunteer cannot make sign-in links");
await q(`update people set role = 'admin' where id = $1`, [ann]);
await as("");
ok((await q(`select role from people where id = $1`, [ann]))[0].role === "volunteer", "a volunteer cannot promote themselves");


// ── admin manages people ────────────────────────────────────────────────────

await as("authenticated", eliz);
ok(/permission denied/.test(await err(`update people set email = 'x@x' where id = $1`, [ann]) ?? ""), "nobody edits email from the app");
await q(`update people set name = 'Ann B.' where id = $1`, [ann]);
ok((await q(`select name from people where id = $1`, [ann]))[0].name === "Ann B.", "an admin renames someone");

// a lost phone: two links, only the newest works

const old = (await q(`select make_link($1) as c`, [ann]))[0].c;
const fresh = (await q(`select make_link($1) as c`, [ann]))[0].c;
await as("anon");
ok((await q(`select invite_info($1) as i`, [old]))[0].i === null, "a newer link retires the older one");
const rel = (await q(`select invite_info($1) as i`, [fresh]))[0].i;
ok(rel?.kind === "relink" && rel?.name === "Ann B." && rel?.role === "volunteer", "a new link greets the person by name");

await as("");
await q(`insert into auth.sessions (user_id) values ($1), ($1), ($2)`, [ann, eliz]);
await as("service_role");
const t2 = await take(fresh);
ok(t2?.person_id === ann && t2?.email === "ann@example.com" && t2?.active === true, "taking a new link returns who it is for");
await q(`select end_sessions($1, $2)`, [ann, fresh]);
await as("");
ok((await q(`select count(*)::int as n from auth.sessions where user_id = $1`, [ann]))[0].n === 0, "a new link signs the person out everywhere");
ok((await q(`select count(*)::int as n from auth.sessions`))[0].n === 1, "and nobody else");
ok((await q(`select claimed_by from invites where code = $1`, [fresh]))[0].claimed_by === ann, "the link records who used it");

// releasing a link after a failed account step

await as("authenticated", daniel);
const r = (await q(`select make_invite('volunteer') as c`))[0].c;
await as("service_role");
await take(r);
await q(`select release_invite($1)`, [r]);
ok((await take(r))?.role === "volunteer", "a released link works again");

// expired and cancelled links

await as("");
const exp = (await q(`insert into invites (role, expires_at) values ('volunteer', now() - interval '1 minute') returning code`))[0].code;
await as("service_role");
ok((await take(exp)) === null, "an expired link cannot be taken");
await as("authenticated", daniel);
const c = (await q(`select make_invite('volunteer') as c`))[0].c;
await q(`select cancel_invite($1)`, [c]);
await as("service_role");
ok((await take(c)) === null, "a cancelled link cannot be taken");


// ── turning access off ──────────────────────────────────────────────────────

await as("authenticated", eliz);
await q(`update people set active = false where id = $1`, [ann]);
await as("authenticated", ann);
ok((await q(`select count(*)::int as n from people`))[0].n === 0, "a turned-off person reads nothing");
await as("authenticated", eliz);
ok(/back on/.test(await err(`select make_link($1)`, [ann]) ?? ""), "no sign-in link for someone turned off");
await q(`update people set active = true where id = $1`, [ann]);

// a relink made while active, then access turned off, reads as nothing

const pend = (await q(`select make_link($1) as c`, [ann]))[0].c;
await q(`update people set active = false where id = $1`, [ann]);
await as("anon");
ok((await q(`select invite_info($1) as i`, [pend]))[0].i === null, "a turned-off person's pending link reads as nothing");
await as("service_role");
ok((await take(pend))?.active === false, "and the claim step can see they are off");


// ── always one admin ────────────────────────────────────────────────────────

await as("authenticated", eliz);
await q(`update people set role = 'volunteer' where id = $1`, [daniel]);
ok((await q(`select role from people where id = $1`, [daniel]))[0].role === "volunteer", "an admin can demote another admin");
ok(/at least one admin/.test(await err(`update people set role = 'volunteer' where id = $1`, [eliz]) ?? ""), "the last admin cannot demote themselves");
ok(/at least one admin/.test(await err(`update people set active = false where id = $1`, [eliz]) ?? ""), "the last admin cannot turn themselves off");

await as("");
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
