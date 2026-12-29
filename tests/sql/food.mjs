// Runs every migration in PGlite and checks the food rules: who sees what,
// and that food moving between intake, spots, boxes, fridges, and compost
// always adds up.
//
// node food.mjs <migrations.sql>

import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const db = new PGlite();
const die = e => { console.log("ERROR:", e.message); process.exit(2); };
process.on("unhandledRejection", die);
process.on("uncaughtException", die);
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const err = async (sql, params) => { try { await q(sql, params); return null; } catch (e) { return e.message; } };
const denied = async (sql, params) => /permission denied/.test((await err(sql, params)) ?? "");

const as = async (role, uid = "") => {
  await db.exec(`reset role`);
  await db.exec(`set test.uid = '${uid}'`);
  if (role) await db.exec(`set role ${role}`);
};

await db.exec(readFileSync(new URL("./stub.sql", import.meta.url), "utf8"));
await db.exec(readFileSync(process.argv[2], "utf8"));
ok(true, "migrations apply");

const person = async (name, role, org = null) => {
  const id = (await one(`insert into auth.users (email) values ($1) returning id`, [`${name}@example.com`])).id;
  await q(`insert into people (id, name, email, role, org) values ($1, $2, $3, $4, $5)`, [id, name, `${name}@example.com`, role, org]);
  return id;
};
await as("");
const eliz = await person("Elizabeth", "admin");
const marcus = await person("Marcus", "volunteer");
const andre = await person("Andre", "driver", "Partner org");

const F1 = "1500e2f7-0000-4000-8000-000000000001";
const F2 = "ca4da738-0000-4000-8000-000000000002";
const amtAt = async (place, id, item, unit) =>
  Number((await one(`select amt from stock where place = $1 and place_id is not distinct from $2 and key = lower($3) and unit = $4`,
    [place, id, item, unit]))?.amt ?? 0);
const boxState = async id => (await one(`select state from boxes where fridge_id = $1`, [id]))?.state;


// ── drivers ─────────────────────────────────────────────────────────────────

await as("authenticated", eliz);
const dcode = (await one(`select make_invite('driver', 'Andre', ' Partner org ') as c`)).c;
ok((await one(`select role, org from invites where code = $1`, [dcode]))?.org === "Partner org", "an admin invites a driver with their org");
await as("service_role");
await q(`select take_invite($1)`, [dcode]);
await as("");
const dee = (await one(`insert into auth.users (email) values ('dee@example.com') returning id`)).id;
await as("service_role");
await q(`select add_person($1, 'Dee', 'dee@example.com', $2)`, [dee, dcode]);
const d = await one(`select role, org from people where id = $1`, [dee]);
ok(d?.role === "driver" && d?.org === "Partner org", "a driver's account carries the role and org from the link");

await as("authenticated", andre);
ok((await q(`select * from people`)).length === 1, "a driver sees only their own row in people");
ok((await q(`select * from donors`)).length === 0 && (await q(`select * from appointments`)).length === 0,
  "a driver reads no donors and no appointments");
ok(/crew/.test((await err(`select save_intake(current_date, null, '[]')`)) ?? ""), "a driver can't log intake");
await as("authenticated", marcus);
ok((await q(`select * from people`)).length === 4, "a volunteer sees the crew list");

await as("anon");
for (const t of ["donors", "intakes", "lines", "products", "spots", "boxes", "drops", "pickups", "events", "appointments", "stock", "visits", "to_sort", "food_in", "ledger"]) {
  if (!(await denied(`select * from ${t}`))) ok(false, `anon cannot read ${t}`);
}
ok(true, "anon reads none of the food tables or views");
ok(await denied(`select boxes_going()`), "anon cannot call the food functions");


// ── donors and intake ───────────────────────────────────────────────────────

await as("authenticated", marcus);
ok(/check/.test((await err(`insert into donors (org, contact) values ('', ' ')`)) ?? ""), "a donor needs an org or a name");
const ruth = (await one(`insert into donors (contact, aka) values ('Ruth', '{Ruth}') returning id`)).id;
const ruthp = (await one(`insert into donors (contact, aka, reach) values ('Ruth Produce', '{"Ruth Produce"}', '423-555-0100') returning id`)).id;
const bimbo = (await one(`insert into donors (org, kind) values ('Bimbo Bakeries USA', 'Food maker') returning id`)).id;
ok(await denied(`delete from donors where id = $1`, [ruth]), "donors can't be deleted, only archived");

const save = (date, donor, lines) => q(`select save_intake($1, $2, $3) as id`, [date, donor, JSON.stringify(lines)]);
ok(/who it's from/.test((await err(`select save_intake(current_date, null, '[{"item":"x"}]')`)) ?? ""), "an intake needs a donor");
ok(/future/.test((await err(`select save_intake(current_date + 30, $1, '[]')`, [ruth])) ?? ""), "an intake can't be dated in the future");
ok(/at least one line/.test((await err(`select save_intake(current_date, $1, '[]')`, [ruth])) ?? ""), "an intake needs a line");
ok(/weighed, counted, or scanned/.test((await err(`select save_intake(current_date, $1, $2)`,
  [ruth, JSON.stringify([{ item: "Bread", kind: "bakery", how: "sheet", qty: 1, unit: "case", lb_per: 12 }])])) ?? ""),
  "the app can't write spreadsheet lines");
ok(/check/.test((await err(`select save_intake(current_date, $1, $2)`,
  [ruth, JSON.stringify([{ item: "Apples", kind: "produce", how: "weigh", qty: 40, unit: "case", lb_per: 40 }])])) ?? ""),
  "a weighed line is in pounds");
ok(/check/.test((await err(`select save_intake(current_date, $1, $2)`,
  [ruth, JSON.stringify([{ item: "Thing", kind: "other", how: "count", qty: 1, unit: "each", lb_per: 1 }])])) ?? ""),
  "Other needs a typed kind");
ok((await q(`select * from intakes`)).length === 0, "a refused intake leaves nothing behind");

await save("2026-11-02", ruthp, [
  { item: " Apples ", kind: "produce", how: "weigh", qty: 42.5, unit: "lb", lb_per: 1 },
  { item: "Watermelon", kind: "produce", how: "count", qty: 5, unit: "each", lb_per: 18 },
  { item: "Takis", kind: "grocery", how: "scan", qty: 8, unit: "pkg", lb_per: 0.62, upc: "0757528007544" },
]);
const L = Object.fromEntries((await q(`select id, item from lines`)).map(r => [r.item, r.id]));
ok(L.Apples && L.Watermelon && L.Takis, "an intake saves its lines, names trimmed");

await q(`update donors set archived_at = current_date where id = $1`, [bimbo]);
await save("2026-11-03", bimbo, [{ item: "Bagels", kind: "bakery", how: "count", qty: 20, unit: "pkg", lb_per: 1.25 }]);
L.Bagels = (await one(`select id from lines where item = 'Bagels'`)).id;
ok((await one(`select archived_at from donors where id = $1`, [bimbo])).archived_at === null, "logging food from an archived donor brings it back");

const waiting = async () => Object.fromEntries((await q(`select item, amt_left, parts from to_sort`)).map(r => [r.item, r]));
ok(Object.keys(await waiting()).sort().join() === "Apples,Bagels,Takis,Watermelon", "new lines wait in to_sort");
ok(Number((await waiting()).Apples.amt_left) === 42.5, "with all of each line left");
await as("");
const oldIntake = (await one(`insert into intakes (on_date, donor_id) values ('2026-06-01', $1) returning id`, [bimbo])).id;
await q(`insert into lines (intake_id, item, kind, how, qty, unit, lb_per) values ($1, 'Popwell', 'grocery', 'sheet', 180, 'case', 9)`, [oldIntake]);
await as("authenticated", andre);
ok((await q(`select * from to_sort`)).length === 0, "a driver sees nothing waiting to sort");
await as("authenticated", marcus);
ok(!(await waiting()).Popwell, "spreadsheet lines never wait to sort");

ok(/check/.test((await err(`insert into products (upc, item, kind, lb_per) values ('12ab', 'x', 'grocery', 1)`)) ?? ""), "a barcode is digits");
await q(`insert into products (upc, item, kind, unit, lb_per, found) values ('0757528007544', 'Takis', 'grocery', 'pkg', 0.62, 'Takis Fuego, 9.9 oz')`);
ok((await one(`select item from products where upc = '0757528007544'`))?.item === "Takis", "a new barcode is remembered");


// ── sorting ─────────────────────────────────────────────────────────────────

const fridge = (await one(`insert into spots (name, kinds) values ('Store fridge 2', '{produce}') returning id`)).id;
const bread = (await one(`insert into spots (name, kinds) values ('Bread rack', '{bakery}') returning id`)).id;
ok(/check/.test((await err(`insert into spots (name, kinds) values ('x', '{candy}')`)) ?? ""), "a spot's kinds come from the list");

const sort = (line, to, id, amt, name = null) => q(`select sort_part($1, $2, $3, $4, $5) as id`, [line, to, id, amt, name]);
await sort(L.Watermelon, "spot", fridge, 3);
ok(Number((await waiting()).Watermelon.amt_left) === 2 && (await waiting()).Watermelon.parts[0]?.to_kind === "spot",
  "to_sort shows what's left and where the parts went");
ok(/Only 2 left/.test((await err(`select sort_part($1, 'spot', $2, 3)`, [L.Watermelon, fridge])) ?? ""), "counted food can't sort past what came in");
ok(/Which fridge/.test((await err(`select sort_part($1, 'box', $2, 1)`, [L.Watermelon, F1])) ?? ""), "a new box needs the fridge's name");
const wbox = (await sort(L.Watermelon, "box", F1, 2, "Ascension Lutheran Church"))[0].id;
ok((await boxState(F1)) === "packing", "sorting to a fridge starts its box");
ok(/all sorted/.test((await err(`select sort_part($1, 'compost', null, 1)`, [L.Watermelon])) ?? ""), "a fully sorted line takes no more");
ok(!(await waiting()).Watermelon, "a fully sorted line leaves to_sort");

await sort(L.Apples, "spot", fridge, 30);
await sort(L.Apples, "compost", null, 14);
ok(await amtAt("compost", null, "apples", "lb") === 14, "weighed food can read a little over what's left, for scale drift");
ok(/all sorted/.test((await err(`select sort_part($1, 'spot', $2, 1)`, [L.Apples, fridge])) ?? ""), "once over, a weighed line is done");
ok(!(await waiting()).Apples, "and leaves to_sort");

await sort(L.Takis, "spot", bread, 8);
await sort(L.Bagels, "spot", bread, 12);
await sort(L.Bagels, "box", F1, 8);
ok(await amtAt("box", F1, "bagels", "pkg") === 8 && await amtAt("spot", bread, "bagels", "pkg") === 12, "stock shows each part where it went");

await q(`select undo_part($1)`, [wbox]);
ok(await amtAt("box", F1, "watermelon", "each") === 0, "undo takes a part back out");
ok(Number((await waiting()).Watermelon?.amt_left) === 2, "an undone part puts the line back in to_sort");
ok(Number((await one(`select qty - (select coalesce(sum(amt), 0) from events where line_id = l.id) as left from lines l where id = $1`, [L.Watermelon])).left) === 2,
  "and the line has that much left to sort again");
await sort(L.Watermelon, "box", F1, 2);


// ── store ───────────────────────────────────────────────────────────────────

const move = (from, fid, item, unit, to, tid, amt, name = null) =>
  q(`select move_food($1, $2, $3, $4, $5, $6, $7, $8)`, [from, fid, item, unit, to, tid, amt, name]);

ok(/Only 12 there/.test((await err(`select move_food('spot', $1, 'Bagels', 'pkg', 'box', $2, 13)`, [bread, F1])) ?? ""), "counted food can't move past what's there");
await move("spot", bread, "BAGELS", "pkg", "box", F1, 4);
ok(await amtAt("box", F1, "bagels", "pkg") === 12, "the same item in a box adds up, whatever its spelling");

const bagelSort = (await one(`select id from events where line_id = $1 and to_kind = 'spot'`, [L.Bagels])).id;
await move("spot", bread, "Bagels", "pkg", "compost", null, 7);
ok(/already moved on/.test((await err(`select undo_part($1)`, [bagelSort])) ?? ""), "undo is refused once the food has moved on");

await move("spot", fridge, "Apples", "lb", "box", F2, 32, "St. Andrews Center");
ok(await amtAt("spot", fridge, "apples", "lb") === 0 && await amtAt("box", F2, "apples", "lb") === 32,
  "moving weighed food over what's logged empties the spot and lands the full weight");
ok((await one(`select amt from events where from_kind = 'adjust' and to_id = $1`, [fridge]))?.amt == 2, "the overage is recorded as an adjustment");

await q(`select save_count('spot', $1, $2)`, [bread, JSON.stringify([{ item: "Takis", unit: "pkg", amt: 5 }, { item: "Bagels", unit: "pkg", amt: 3 }])]);
const given = await one(`select amt, how from events where to_kind = 'clients' and item = 'Takis'`);
ok(given?.amt == 3 && given?.how === "count", "a lower count in a spot means clients took it");
ok((await one(`select amt from events where from_kind = 'adjust' and item = 'Bagels' and to_id = $1`, [bread]))?.amt == 2, "a higher count is an adjustment in");
ok((await one(`select counted_at from spots where id = $1`, [bread])).counted_at !== null, "saving a count dates the spot");

await q(`select scan_out($1, 'takis', 'pkg')`, [bread]);
ok(await amtAt("spot", bread, "takis", "pkg") === 4, "a scan-out takes one off the spot");
ok(/none left/.test((await err(`select scan_out($1, 'Watermelon', 'each')`, [bread])) ?? ""), "a scan-out needs stock on that spot");

ok(/Move everything out/.test((await err(`update spots set removed_at = now() where id = $1`, [bread])) ?? ""), "a spot with food in it can't be removed");
const empty = (await one(`insert into spots (name) values ('Spare shelf') returning id`)).id;
await q(`update spots set removed_at = now() where id = $1`, [empty]);
ok(/spot is gone/.test((await err(`select move_food('spot', $1, 'Takis', 'pkg', 'spot', $2, 1)`, [bread, empty])) ?? ""), "a removed spot takes no food");


// ── boxes and drop-off ──────────────────────────────────────────────────────

const F3 = "36830205-0000-4000-8000-000000000003";
await save("2026-11-04", bimbo, [{ item: "Buns", kind: "bakery", how: "count", qty: 4, unit: "pkg", lb_per: 1 }]);
const buns = (await one(`select id from lines where item = 'Buns'`)).id;
await q(`select undo_part($1)`, [(await sort(buns, "box", F3, 1, "Helping Hands"))[0].id]);
ok(/Pack something/.test((await err(`select set_box($1, 'ready')`, [F3])) ?? ""), "an empty box can't be marked ready");
ok(/packing, then ready/.test((await err(`select set_box($1, 'out')`, [F1])) ?? ""), "a box can't skip ready");
await q(`select set_box($1, 'ready')`, [F1]);
await q(`select set_box($1, 'ready')`, [F2]);
await q(`select set_box($1, 'packing')`, [F2]);
ok((await boxState(F2)) === "packing", "a ready box can go back to packing");
await q(`select set_box($1, 'ready')`, [F2]);

await as("authenticated", andre);
const going = (await one(`select boxes_going() as b`)).b;
ok(going.length === 2 && going.find(b => b.fridge_id === F1)?.lines.length === 2, "a driver sees ready boxes and what's in them");
ok(/only pick up ready/.test((await err(`select set_box($1, 'packing')`, [F1])) ?? ""), "a driver can't unpack a box");
ok(/not carrying/.test((await err(`select close_drop($1, 'stocked', $2)`, [F1, `${F1}/a.jpg`])) ?? ""), "a drop needs the box out first");
await q(`select set_box($1, 'out')`, [F1]);
const mine = async () => (await one(`select boxes_going() as b`)).b.find(b => b.fridge_id === F1);
ok((await mine()).mine === true && (await mine()).taken_by === "Andre", "a box says who took it");
await as("authenticated", dee);
ok((await mine()).mine === false && /only put back a box you took/.test((await err(`select set_box($1, 'ready')`, [F1])) ?? ""), "another driver can't put it back");
ok(/not carrying/.test((await err(`select close_drop($1, 'stocked', $2)`, [F1, `${F1}/a.jpg`])) ?? ""), "or close its drop");
await as("authenticated", andre);
await q(`select set_box($1, 'ready')`, [F1]);
ok((await mine()).state === "ready" && (await mine()).taken_by === null && (await mine()).lines.length === 2, "the driver who took it can put it back, with the food still in it");
await q(`select set_box($1, 'out')`, [F1]);
await as("authenticated", marcus);
await q(`select set_box($1, 'ready')`, [F1]);
ok((await boxState(F1)) === "ready", "the crew can put back any box");
await as("authenticated", andre);
await q(`select set_box($1, 'out')`, [F1]);
await as("authenticated", marcus);
ok(/out for delivery/.test((await err(`select move_food('box', $1, 'Bagels', 'pkg', 'compost', null, 1)`, [F1])) ?? ""), "an out box can't be changed");
ok(/out for delivery/.test((await err(`select sort_part($1, 'box', $2, 1)`, [buns, F1])) ?? ""), "or sorted into");

await as("authenticated", andre);
ok(/photo is required/.test((await err(`select close_drop($1, 'stocked', '')`, [F1])) ?? ""), "a drop needs a photo");
ok(/photo is required/.test((await err(`select close_drop($1, 'stocked', $2)`, [F1, `${F2}/x.jpg`])) ?? ""), "the photo has to be under this fridge");
await q(`insert into storage.objects (bucket_id, name) values ('drops', $1)`, [`${F1}/p1.jpg`]);
ok((await q(`select * from storage.objects`)).length === 0, "a driver adds a photo but can't browse them");
const drop = (await one(`select close_drop($1, 'low', $2, $3, $4, ' Door sticks ') as id`,
  [F1, `${F1}/p1.jpg`, JSON.stringify([{ item: "watermelon", unit: "each" }]), JSON.stringify({ cleaned: true, door: false })])).id;
const dr = await one(`select * from drops where id = $1`, [drop]);
ok(dr?.lb == 15 && dr?.org === "Partner org" && dr?.status === "low" && dr?.note === "Door sticks" && dr?.checks?.door === false,
  "a drop records pounds that went in, the driver's org, status, checks, and note");
ok((await q(`select * from drops`)).length === 1, "a driver reads their own drop");
await q(`select mark_posted($1)`, [drop]);

await as("authenticated", marcus);
ok((await one(`select map_posted_at from drops where id = $1`, [drop])).map_posted_at !== null, "the app records the map post");
ok(await amtAt("box", F1, "watermelon", "each") === 2 && await amtAt("box", F1, "bagels", "pkg") === 0,
  "what didn't go in stays in the box, the rest is gone");
ok((await boxState(F1)) === "packing", "the box comes back to packing");
ok((await q(`select * from events where drop_id = $1 and to_kind = 'fridge'`, [drop])).length === 1, "each item dropped is a row for the spreadsheet");
await as("authenticated", andre);
ok(/Drivers can only/.test((await err(`select set_box($1, 'ready')`, [F1])) ?? ""), "a driver can't mark a box ready");


// ── compost ─────────────────────────────────────────────────────────────────

await as("authenticated", andre);
ok(/crew/.test((await err(`select compost_pickup()`)) ?? ""), "drivers never close out compost");
await as("authenticated", marcus);
const binLb = Number((await one(`select sum(lb) as lb from stock where place = 'compost'`)).lb);
const pk = (await one(`select compost_pickup(null, ' GreenSpot ') as id`)).id;
const pr = await one(`select * from pickups where id = $1`, [pk]);
ok(Number(pr.lb) === Math.round(binLb * 10) / 10 && pr.who === "GreenSpot", "a pickup with no weight uses the bin's estimate");
ok((await q(`select * from stock where place = 'compost'`)).length === 0, "a pickup empties the bin");
ok(/empty/.test((await err(`select compost_pickup(20)`)) ?? ""), "an empty bin has nothing to pick up");


// ── merging donors ──────────────────────────────────────────────────────────

await save("2026-11-04", ruth, [{ item: "Kale", kind: "produce", how: "weigh", qty: 5, unit: "lb", lb_per: 1 }]);
await q(`update donors set org = 'Ruth''s Produce Co' where id = $1`, [ruthp]);
await q(`select merge_donors($1, $2)`, [ruthp, ruth]);
const kept = await one(`select * from donors where id = $1`, [ruthp]);
ok((await q(`select * from intakes where donor_id = $1`, [ruthp])).length === 2, "merging moves the other name's intakes over");
ok(kept.aka.includes("Ruth") && kept.aka.includes("Ruth Produce") && kept.reach === "423-555-0100", "the kept donor gains the other name as an alias");
ok((await q(`select * from donors where id = $1`, [ruth])).length === 0, "the merged name is gone");


// ── appointments ────────────────────────────────────────────────────────────

await as("");
await q(`insert into appointments (id, starts_at, name) values ('a1', '2026-11-05 15:00Z', 'Tasha W.'), ('a2', '2026-11-05 16:00Z', 'Luis R.'),
  ('a3', '2026-11-05 17:00Z', 'Denise')`);
await q(`update appointments set cancelled = true where id = 'a3'`);
await as("authenticated", marcus);
await q(`select set_done('a1', true)`);
ok(/gone/.test((await err(`select set_done('a3', true)`)) ?? ""), "a cancelled appointment can't be marked done");
const v = await one(`select * from visits where on_date = '2026-11-05'`);
ok(Number(v?.booked) === 2 && Number(v?.done) === 1, "households served counts done appointments, not cancelled ones");
ok(!Object.keys(v).includes("name"), "the households view carries no names");
await as("authenticated", andre);
ok((await q(`select * from visits`)).length === 0, "a driver reads no appointment counts");


// ── reports ─────────────────────────────────────────────────────────────────

await as("authenticated", marcus);
const fin = Object.fromEntries((await q(`select * from food_in`)).map(r => [r.item, r]));
const n = v => v === null ? null : Number(v);
ok(n(fin.Apples.lb) === 42.5 && n(fin.Apples.lb_to_store) === 30 && n(fin.Apples.lb_to_compost) === 14 && n(fin.Apples.lb_left) === 0,
  "food_in shows a line's pounds and where they went, never less than zero left");
ok(fin.Apples.org === "Ruth's Produce Co", "food_in names the donor as it is now, after merges");
ok(n(fin.Watermelon.lb_to_store) === 54 && n(fin.Watermelon.lb_to_boxes) === 36 && n(fin.Watermelon.lb_left) === 0,
  "counted lines turn into pounds");
ok(fin.Popwell.lb_to_store === null && fin.Popwell.lb_left === null && n(fin.Popwell.lb) === 1620, "spreadsheet lines carry pounds but no sorting");

const led = await q(`select * from ledger`);
const sortApple = led.find(r => r.item === "Apples" && r.from_kind === "line" && r.to_kind === "spot");
ok(sortApple?.from_name === "Intake from Ruth's Produce Co" && sortApple.to_name === "Store fridge 2" && sortApple.by_name === "Marcus",
  "the ledger names where food came from, where it went, and who moved it");
const dropRow = led.find(r => r.drop_id === drop);
ok(dropRow?.to_name === "Ascension Lutheran Church" && dropRow.drop_org === "Partner org" && dropRow.drop_status === "low" && dropRow.by_name === "Andre",
  "drop rows carry the fridge, the driver's org, and how full it was left");
ok(led.find(r => r.pickup_id === pk)?.to_name === "Picked up by GreenSpot", "compost pickups name who took it");
ok(led.some(r => r.to_kind === "clients" && r.to_name === "Clients"), "food that went home with clients says so");
await as("authenticated", andre);
ok((await q(`select * from food_in`)).length === 0 && (await q(`select * from ledger`)).length === 0, "a driver reads no report rows");


// ── food nobody has weighed yet ─────────────────────────────────────────────

await as("authenticated", marcus);
await q(`insert into products (upc, item, kind, unit, per_pack) values ('0036000291452', 'Dinner rolls', 'bakery', 'pkg', 24)`);
await save("2026-11-06", bimbo, [
  { item: "Dinner rolls", kind: "bakery", how: "count", qty: 8, unit: "pkg", per_pack: 24, lb_per: null },
  { item: "Dinner rolls", kind: "bakery", how: "count", qty: 2, unit: "pkg", per_pack: 12, lb_per: null },
  { item: "Popcorn", kind: "grocery", how: "count", qty: 3, unit: "sleeve", per_pack: null, lb_per: null },
]);
const roll = await q(`select * from lines where item = 'Dinner rolls' order by id`);
ok(n(roll[0].per_pack) === 24 && roll[0].lb_per === null, "counted food saves with how many per pack and no weight");
ok(/check/.test((await err(`select save_intake(current_date, $1, $2)`,
  [bimbo, JSON.stringify([{ item: "Ham", kind: "meat", how: "weigh", qty: 4, unit: "lb", lb_per: null }])])) ?? ""), "weighed food still needs its pounds");
const rolls = async () => (await q(`select * from food_in where item = 'Dinner rolls' order by line_id`));
ok(n((await rolls())[0].pieces) === 192 && (await rolls())[0].lb === null && (await rolls())[0].lb_left === null, "food_in shows pieces, and no pounds rather than zero");

const F4 = "5f0c1111-0000-4000-8000-000000000004";
await sort(roll[0].id, "spot", bread, 3);
await sort(roll[0].id, "compost", null, 1);
await sort(roll[0].id, "box", F4, 4, "Glass St");
ok((await one(`select lb from stock where place = 'spot' and key = 'dinner rolls'`)).lb === null, "its stock has a count and no pounds");
ok(/no weight|has a weight/.test((await err(`select compost_pickup()`)) ?? ""), "a bin of unweighed food needs its pounds typed");
await move("spot", bread, "Dinner rolls", "pkg", "box", F4, 1);
await q(`select set_box($1, 'ready')`, [F4]);
await q(`select set_box($1, 'out')`, [F4]);
const drop2 = (await one(`select close_drop($1, 'stocked', $2) as id`, [F4, `${F4}/a.jpg`])).id;
ok(n((await one(`select lb from drops where id = $1`, [drop2])).lb) === 0 && await amtAt("box", F4, "dinner rolls", "pkg") === 0, "unweighed food can be dropped off");

await sort(roll[1].id, "spot", bread, 2);
await as("authenticated", andre);
ok(/crew/.test((await err(`select set_weight($1, 1.5)`, [roll[0].id])) ?? ""), "a driver can't add weights");
await as("authenticated", marcus);
ok(/what one weighs/.test((await err(`select set_weight($1, 0)`, [roll[0].id])) ?? ""), "a weight has to be more than zero");
ok((await one(`select set_weight($1, 1.5) as c`, [roll[0].id])).c === 1, "adding a weight fills in the same item in the same pack size");
ok(n((await one(`select lb_per from products where upc = '0036000291452'`)).lb_per) === 1.5, "and its barcode");
ok(n((await rolls())[0].lb) === 12 && n((await rolls())[0].lb_to_store) === 4.5 && (await rolls())[1].lb === null, "its pounds show up, and other pack sizes wait for theirs");
ok(n((await one(`select lb from drops where id = $1`, [drop2])).lb) === 7.5, "a drop that already happened gets its pounds");
ok(n((await one(`select lb from stock where place = 'spot' and key = 'dinner rolls'`)).lb) === 6, "on a shelf with both, the unweighed packs borrow the known weight");
ok(/already has/.test((await err(`select set_weight($1, 9)`, [roll[0].id])) ?? ""), "a typed weight can't be overwritten this way");
await as("anon");
ok(await denied(`select set_weight(1, 1)`), "anon can't add weights");


// ── nobody writes the ledger directly ───────────────────────────────────────

await as("authenticated", andre);
ok((await q(`select * from events`)).length === 0 && (await q(`select * from stock`)).length === 0 && (await q(`select * from lines`)).length === 0,
  "a driver reads no ledger, stock, or intake lines");

await as("authenticated", eliz);
ok(await denied(`insert into events (item, kind, unit, lb_per, amt, from_kind, to_kind) values ('x', 'other', 'each', 1, 1, 'adjust', 'compost')`),
  "even an admin can't write events directly");
ok(await denied(`update events set amt = 1`) && await denied(`delete from events`), "or change or delete them");
ok(await denied(`insert into boxes (fridge_id, name) values ($1, 'x')`, [F2]), "boxes change only through the food functions");
ok(await denied(`select held('spot', null, 'x', 'each')`), "inside helpers aren't callable from the app");

await as("");
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
