// Intake and Sort. Intake logs what came in from a donor. Sort puts each part
// of it in a store spot, a fridge box, or compost.
//
// This file loads before app.js and only defines things. It uses $, esc, sb,
// CFG, state, store, show, toast, openSheet, closeSheet, busy and unbusy from
// app.js, which starts the app.


// ── words and numbers ───────────────────────────────────────────────────────

// Feeding America's retail donation categories. Food banks and retailers count
// donations by these, so Seed's grant numbers line up with theirs.

const KIND = {
  bakery:  { label: "Bread & baked goods", hint: "bread, buns, pastry, cakes", color: "#c8962a" },
  produce: { label: "Produce", hint: "fruit, vegetables, greens", color: "#4f8a3a" },
  refrig:  { label: "Refrigerated", hint: "dairy, eggs, deli, prepared food", color: "#6a8fb8" },
  frozen:  { label: "Frozen", hint: "anything that comes in frozen", color: "#3a8a8a" },
  meat:    { label: "Meat", hint: "meat, poultry, fish", color: "#b5542d" },
  grocery: { label: "Grocery food", hint: "canned, boxed, dry, snacks, drinks", color: "#a0714f" },
  nonfood: { label: "Non-food", hint: "toiletries, hygiene, paper goods, diapers", color: "#8a5a9a" },
  other:   { label: "Other", hint: "", color: "#8b8b80" },
};

const UNITS = {
  each: ["each", "each"], case: ["case", "cases"], pkg: ["pack", "packs"], box: ["box", "boxes"], bag: ["bag", "bags"],
  cbag: ["commercial bag", "commercial bags"], lgbox: ["large box", "large boxes"], bbox: ["banana box", "banana boxes"],
  crate: ["crate", "crates"], flat: ["flat", "flats"], tray: ["tray", "trays"], tote: ["30 gal tote", "30 gal totes"],
  loaf: ["loaf", "loaves"], head: ["head", "heads"], carton: ["carton", "cartons"], gallon: ["gallon", "gallons"],
  pint: ["pint", "pints"], cube: ["block", "blocks"], container: ["container", "containers"], lb: ["lb", "lb"],
};

const DONOR_KINDS = ["Grocery store", "Food maker", "Bakery", "Farm or garden", "Restaurant", "Distributor", "Church or group", "Person"];

const fmt = n => (Math.round(n * 10) / 10).toLocaleString();
const fmt0 = n => Math.round(n).toLocaleString();
const fmt2 = n => (Math.round(n * 100) / 100).toLocaleString();
const round3 = n => Math.round(n * 1000) / 1000;

// Seed works on Chattanooga time, the same as the database.

const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const fmtDate = iso => new Date(iso + "T12:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

const unitWord = (u, n) => (UNITS[u] ?? [u, /s$/i.test(u) ? u : `${u}s`])[n === 1 ? 0 : 1];
const amtText = (unit, n) => unit === "each" ? fmt(n) : `${fmt(n)} ${unitWord(unit, n)}`;
const lineText = l => `${amtText(l.unit, l.qty)} ${l.item.toLowerCase()}`;
const lineLb = l => l.lb_per ? l.qty * l.lb_per : null;
const lineLbs = lines => lines.map(l => ({ lb: lineLb(l) }));
const packText = l => l.per_pack ? `${fmt(l.per_pack)} per ${unitWord(l.unit, 1)}, ${fmt(l.qty * l.per_pack)} in all · ` : "";
const kindText = l => l.kind === "other" && l.other_kind ? l.other_kind : KIND[l.kind]?.label ?? l.kind;
const kindDot = l => `<span class="dot" style="background:${KIND[l.kind]?.color ?? KIND.other.color}"></span>`;

const HOW = { weigh: "weighed", count: "counted", scan: "scanned", sheet: "from the old spreadsheet" };

function howText(l) {
  if (l.how === "weigh") return `${esc(kindText(l))} · weighed`;
  return `${esc(kindText(l))} · ${HOW[l.how]} · ${esc(packText(l))}${l.lb_per ? `${fmt2(l.lb_per)} lb each · ≈${fmt(lineLb(l))} lb` : NOWEIGHT}`;
}

const why = e => /fetch|network/i.test(e?.message ?? "") ? "Can't reach Seed. Check your signal." : e?.message ?? "Something went wrong.";

function wide() { return matchMedia("(min-width: 900px)").matches; }

// Redraws the screen in place, keeping the scroll.

function paint(html, after) {
  $("#view").innerHTML = html;
  after?.($("#view"));
  tabs();
}


// ── weights ─────────────────────────────────────────────────────────────────

// Every weight box takes pounds, ounces, pounds and ounces, grams, or kilos.
// The database only ever gets pounds. W holds what's typed: u is the unit, a
// the number, b the ounces in lb + oz.

const WUNITS = { lb: ["lb", 1], oz: ["oz", 1 / 16], lboz: ["lb + oz", 1], g: ["g", 1 / 453.59237], kg: ["kg", 2.20462262] };
const trimNum = (n, d) => String(Number(n.toFixed(d)));

function newW(lb, u = "lb") {
  const W = { u, a: "", b: "", typed: false };
  if (+lb > 0) {
    if (u === "lboz") {
      const oz = Math.round(+lb * 160) / 10;
      Object.assign(W, { a: String(Math.floor(oz / 16)), b: trimNum(oz % 16, 1) });
    } else W.a = trimNum(+lb / WUNITS[u][1], { oz: 2, g: 1 }[u] ?? 4);
  }
  return W;
}

const blankW = W => !String(W.a).trim() && !(W.u === "lboz" && String(W.b).trim());

// Pounds, to d decimals. NaN when what's typed isn't a number.

function toLb(W, d = 3) {
  const lb = Number(String(W.a).trim()) * WUNITS[W.u][1] + (W.u === "lboz" ? Number(String(W.b).trim()) / 16 : 0);
  return Number(lb.toFixed(d));
}

function weightBox(id, W, attrs = "") {
  return `<span class="wbox"><input class="t" id="${id}" inputmode="decimal" autocomplete="off" placeholder="${W.u === "lboz" ? "lb" : "0"}" value="${esc(W.a)}" ${attrs}>
    ${W.u === "lboz" ? `<input class="t" id="${id}Oz" inputmode="decimal" autocomplete="off" placeholder="oz" value="${esc(W.b)}" aria-label="Ounces">` : ""}
    <select class="t" id="${id}U" aria-label="Weight unit">${Object.entries(WUNITS).map(([k, u]) =>
      `<option value="${k}" ${W.u === k ? "selected" : ""}>${u[0]}</option>`).join("")}</select></span>`;
}

// A new unit rereads a number they typed. A weight the app filled in gets
// converted, so it stays the same weight.

function bindWeight(b, id, W, { input = () => {}, redraw, enter = () => {} }) {
  for (const [sel, k] of [[`#${id}`, "a"], [`#${id}Oz`, "b"]]) {
    const el = $(sel, b);
    if (!el) continue;
    el.oninput = () => { W[k] = el.value; W.typed = true; input(); };
    el.onkeydown = e => { if (e.key === "Enter") enter(); };
  }
  $(`#${id}U`, b).onchange = e => {
    const u = e.target.value;
    if (W.typed || blankW(W)) Object.assign(W, { u, b: u === "lboz" ? W.b : "" });
    else Object.assign(W, newW(toLb(W, 4), u));
    redraw();
  };
}

// How much of an item: a weight for weighed food, a count for the rest. P.amt
// holds the count and P.W the weight.

const partAmt = (P, unit) => unit === "lb" ? toLb(P.W ??= newW()) : +P.amt;

function setPart(P, unit, amt) {
  if (unit === "lb") P.W = newW(amt || 0, "lb");
  else P.amt = amt ? String(amt) : "";
  if (unit === "lb" && amt) P.W.a = String(amt);
}

function partBox(P, unit, id) {
  if (unit === "lb") return weightBox(id, (P.W ??= newW()));
  return `<input class="t bigin" id="${id}" inputmode="decimal" placeholder="0" value="${esc(P.amt)}">
    <b>${unit === "each" ? "" : esc(unitWord(unit, 2))}</b>`;
}

function bindPart(b, P, unit, id, check, redraw, enter) {
  if (unit === "lb") return bindWeight(b, id, P.W, { input: check, redraw, enter });
  const pi = $(`#${id}`, b);
  pi.oninput = () => { P.amt = pi.value; check(); };
  pi.onkeydown = e => { if (e.key === "Enter") enter(); };
}

// Pounds for one row, and for a list where some rows have no weight yet.

const NOWEIGHT = "no weight yet";
const hasLb = r => r.lb !== null && r.lb !== undefined;
const lbOne = r => hasLb(r) ? `≈${fmt(r.lb)} lb` : NOWEIGHT;

function lbNote(rows, f = fmt) {
  const known = rows.filter(hasLb);
  const n = rows.length - known.length;
  if (n && !known.length) return NOWEIGHT;
  return `≈${f(known.reduce((a, r) => a + Number(r.lb), 0))} lb${n ? ` + ${n} with ${NOWEIGHT}` : ""}`;
}


// ── what the app has loaded ─────────────────────────────────────────────────

// Supabase hands back at most 1000 rows, so the item list reads the newest
// 1000 lines. Older items still show up once they're logged again.

const food = {
  donors: [],
  intakes: [],
  lines: [],
  waiting: [],
  spots: [],
  boxes: [],
  stock: [],
  pickups: [],
  going: [],
  products: {},
  fridges: null,
  fridgesAt: 0,
};

const FOOD_Q = {
  donors: () => sb.from("donors").select("*"),
  intakes: () => sb.from("intakes").select("id, on_date, donor_id, created_at").order("created_at", { ascending: false }).limit(1000),
  lines: () => sb.from("lines").select("id, intake_id, item, kind, other_kind, how, unit, per_pack, lb_per").order("id", { ascending: false }).limit(1000),
  waiting: () => sb.from("to_sort").select("*").order("id"),
  spots: () => sb.from("spots").select("*").order("name"),
  boxes: () => sb.from("boxes").select("fridge_id, name, addr, state, changed_at"),
  stock: () => sb.from("stock").select("*"),
  pickups: () => sb.from("pickups").select("*").order("at", { ascending: false }).limit(20),
  going: () => sb.rpc("boxes_going"),
};

async function loadFood(keys) {
  const res = await Promise.all(keys.map(k => FOOD_Q[k]()));
  const bad = res.find(r => r.error);
  if (bad) throw new Error(bad.error.message);
  keys.forEach((k, i) => (food[k] = res[i].data ?? []));
  if (keys.includes("lines") || keys.includes("intakes")) catalog.cache = null;
}

// Loads what a screen needs, then draws it, unless they've moved on.

async function foodScreen(keys, draw) {
  const here = location.hash;
  foodScreen.drawn = null;
  show(`<p class="muted">Loading…</p>`);
  try {
    await loadFood(keys);
  } catch {
    if (location.hash === here) failed("Check your signal and try again.", () => foodScreen(keys, draw));
    return;
  }
  tabs();
  if (location.hash !== here || !state.me) return;
  draw(true);
  foodScreen.drawn = here;
}

// The fridge map can answer after the screen is drawn. Its statuses fill in
// then, if they're still on that screen.

function withMap(here, redraw) {
  loadFridges().then(() => { if (location.hash === here && foodScreen.drawn === here) redraw(); }, () => {});
}

// Signing out, or in as someone else, starts clean. The fridge list is public
// and stays.

function forgetFood() {
  draft = lineDraft = null;
  Object.assign(pick, { q: "", donor: null, date: "", changing: false });
  Object.assign(food, { donors: [], intakes: [], lines: [], waiting: [], spots: [], boxes: [], stock: [], pickups: [], going: [], products: {} });
  catalog.cache = null;
}

const donorById = id => food.donors.find(d => d.id === id);
const donorName = d => d ? d.org?.trim() || d.contact?.trim() || "Someone" : "Not recorded";

const waitingRows = () => food.waiting.map(w => ({ lb: w.lb_per ? Math.max(0, w.amt_left) * w.lb_per : null }));

// What the app has learned: every item ever logged, including on the intake in
// progress. packs holds each way it comes in (packs of 10, packs of 6, by
// weight) with its latest details, how often, and which donors bring it.

const packKey = (unit, per) => `${unit}|${per ? Number(per) : ""}`;
const knownLb = (item, unit, per) => catalog().get(item.trim().toLowerCase())?.weights[packKey(unit, per)] ?? null;

function catalog() {
  if (catalog.cache) return catalog.cache;
  const donorOf = Object.fromEntries(food.intakes.map(i => [i.id, i.donor_id]));
  const m = new Map();
  const now = (draft?.lines ?? []).map(l => ({ ...l, donor: draft.donor }));
  for (const [at, l] of [...[...food.lines].sort((a, b) => a.id - b.id), ...now].entries()) {
    const k = l.item.trim().toLowerCase();
    const e = m.get(k) ?? { weights: {}, packs: new Map() };
    Object.assign(e, { item: l.item.trim(), kind: l.kind, other_kind: l.other_kind ?? "", unit: l.unit, per_pack: l.per_pack ? Number(l.per_pack) : null });
    if (l.lb_per && l.unit !== "lb") e.weights[packKey(l.unit, l.per_pack)] = Number(l.lb_per);
    const pk = packKey(l.unit, l.per_pack);
    const p = e.packs.get(pk) ?? { n: 0, donors: {} };
    Object.assign(p, { key: pk, item: e.item, kind: e.kind, other_kind: e.other_kind, how: l.unit === "lb" ? "weigh" : "count",
      unit: e.unit, per_pack: e.per_pack, lb_per: e.weights[pk] ?? null, at });
    p.n++;
    const d = l.donor ?? donorOf[l.intake_id] ?? "-";
    p.donors[d] = (p.donors[d] ?? 0) + 1;
    e.packs.set(pk, p);
    m.set(k, e);
  }
  return (catalog.cache = m);
}

const allPacks = () => [...catalog().values()].flatMap(e => [...e.packs.values()]);

function usualFor(donorId) {
  const all = allPacks();
  const mine = all.filter(e => e.donors[donorId]).sort((a, b) => b.donors[donorId] - a.donors[donorId] || b.at - a.at).slice(0, 24);
  const rest = all.filter(e => !e.donors[donorId]).sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 12);
  return { mine, rest };
}

// Learned items that match what's typed. The donor's usual ones come first.

function learnedHits(q) {
  const t = q.trim().toLowerCase();
  const { mine, rest } = usualFor(draft?.donor);
  if (!t) return [...mine, ...rest].slice(0, 6);
  const d = draft?.donor;
  return allPacks().filter(p => p.item.toLowerCase().includes(t))
    .sort((a, b) => b.item.toLowerCase().startsWith(t) - a.item.toLowerCase().startsWith(t) || (b.donors[d] ?? 0) - (a.donors[d] ?? 0) || b.n - a.n).slice(0, 6);
}

// A pill shows what it fills in.

function packPill(p) {
  const bits = p.how === "weigh" ? ["by weight"]
    : [p.per_pack ? `${fmt(p.per_pack)} per ${unitWord(p.unit, 1)}` : p.unit === "each" ? "" : unitWord(p.unit, 1), p.lb_per ? `${fmt2(p.lb_per)} lb` : ""];
  return `<button data-usual="${esc(p.item)}" data-pack="${esc(p.key)}">${esc(p.item)}<small>${esc(bits.filter(Boolean).join(" · ") || "each")}</small></button>`;
}

const packOf = x => catalog().get(x.dataset.usual.toLowerCase()).packs.get(x.dataset.pack);
const pillFill = p => ({ ...prefill({ ...p, weights: { [p.key]: p.lb_per } }), how: p.how });

// What a usual item or a typed name fills into a new line.

function prefill(e) {
  const pre = { item: e.item, kind: e.kind, other_kind: e.other_kind };
  if (e.unit !== "lb") Object.assign(pre, { unit: e.unit, per_pack: e.per_pack ? String(e.per_pack) : "", one: newW(e.weights[packKey(e.unit, e.per_pack)]) });
  return pre;
}


// ── the intake being logged ─────────────────────────────────────────────────

// The drop-off in progress lives on this phone until it's saved, so a closed
// app or a lost signal never loses the lines.

let draft = null;
let lineDraft = null;
const pick = { q: "", donor: null, date: "", changing: false };

const draftKey = () => `seed.intake.${state.me.id}`;
const saveDraft = () => {
  catalog.cache = null;
  return draft ? store.set(draftKey(), draft) : store.del(draftKey());
};

function strip(on) {
  const n = food.waiting.length;
  return `<nav class="strip">
    <a href="#intake" class="${on === "intake" ? "on" : ""}">New intake<small>log what came in</small></a>
    <a href="#sort" class="${on === "sort" ? "on" : n ? "wait" : ""}" id="toSort">
      <span>To sort${n ? `<span class="ct">${n}</span>` : ""}</span><small>${n ? waitingRows().some(hasLb) ? `${lbNote(waitingRows().filter(hasLb), fmt0)} waiting` : NOWEIGHT : "nothing waiting"}</small></a>
  </nav>`;
}

function waitingNote() {
  if (!food.waiting.length) return "";
  const rows = waitingRows();
  const known = rows.filter(hasLb), n = rows.length - known.length;
  const what = known.length ? `${lbNote(known, fmt0)} of food that came in${n ? `, plus ${n} item${n === 1 ? "" : "s"} with ${NOWEIGHT},` : ""}` : `${n} item${n === 1 ? "" : "s"} that came in`;
  return `<div class="note narrow">${what} still need${!known.length && n > 1 ? "" : "s"} sorting. <a href="#sort">Sort it</a></div>`;
}

async function intake() {
  if (state.me && !draft) draft = store.get(draftKey());
  await foodScreen(["donors", "intakes", "lines", "waiting"], drawIntake);
}

function drawIntake(first) {
  const html = wide() ? intakeDesk() : !draft || pick.changing ? intakeStart() : intakePhone();
  (first ? show : paint)(html, bindIntake);
}

function recentDonors() {
  const seen = new Set();
  return food.intakes
    .map(i => i.donor_id)
    .filter(id => id && !seen.has(id) && seen.add(id))
    .map(donorById)
    .filter(d => d && !d.archived_at)
    .slice(0, 4);
}

// Suggestions while typing. Recent donors show before anything is typed.

function donorHits() {
  const q = (pick.q ?? "").trim().toLowerCase();
  if (!q) {
    const recent = recentDonors();
    return `${recent.length ? `<label class="f">Recent</label><div class="chips">${recent.map(d =>
      `<button class="${pick.donor === d.id ? "on" : ""}" data-pick="${d.id}">${esc(donorName(d))}</button>`).join("")}</div>` : ""}
      <button class="btn alt slim" style="margin-top:10px" data-newdonor>＋ New donor</button>`;
  }
  const hits = food.donors
    .filter(d => [d.org, d.contact, d.address, ...(d.aka ?? [])].some(s => s?.toLowerCase().includes(q)))
    .sort((a, b) => !!a.archived_at - !!b.archived_at || donorName(a).localeCompare(donorName(b)))
    .slice(0, 8);
  const exact = food.donors.some(d => [d.org, d.contact].some(s => s?.trim().toLowerCase() === q));
  return `${hits.map(d => `
    <div class="line hit ${pick.donor === d.id ? "on" : ""}" data-pick="${d.id}">
      <div class="grow"><div class="nm">${esc(donorName(d))}</div>
      <div class="small muted">${d.archived_at ? "archived" : esc([d.kind, d.address].filter(Boolean).join(" · ")) || "&nbsp;"}</div></div>
    </div>`).join("")}
    ${exact ? "" : `<button class="btn alt slim" style="margin-top:8px" data-newdonor>＋ Add “${esc(pick.q.trim())}” as a new donor</button>`}`;
}

// Phone, step one: who it's from and when. Also where they come back to
// change either one mid-intake.

function intakeStart() {
  return `${strip("intake")}
  <h1>${draft ? "Change who or when" : "New intake"}</h1>
  <div class="card narrow">
    <label class="f" for="donorQ" style="margin-top:0">Who's it from?</label>
    <input class="t" id="donorQ" placeholder="Business, nonprofit, or person" autocomplete="off" value="${esc(pick.q)}">
    <div id="donorHits" style="margin-top:6px">${donorHits()}</div>
    <label class="f" for="intakeDate">Date</label>
    <input class="t" type="date" id="intakeDate" max="${todayIso()}" value="${pick.date || todayIso()}">
    <p class="small muted" style="margin:6px 2px 0">Logging an older drop-off? Change the date.</p>
    <div style="margin-top:14px"><button class="btn" id="startIntake" ${pick.donor ? "" : "disabled"}>${draft ? "Back to the items" : "Start logging items"}</button></div>
    <a class="link" href="#donors" style="display:inline-block;margin-top:8px">All donors</a>
  </div>`;
}

function lineRows() {
  return draft.lines.length ? draft.lines.map((l, i) => `
    <div class="line">
      ${kindDot(l)}
      <div class="grow"><div class="nm">${esc(lineText(l))}</div><div class="small muted">${howText(l)}</div></div>
      <button class="x" data-del="${i}" aria-label="Remove">×</button>
    </div>`).join("") : `<div class="empty">Nothing logged yet.</div>`;
}

function intakeButtons() {
  return `<div class="btns" style="margin-top:6px">
    <button class="btn alt" id="cancelIntake">Cancel</button>
    <button class="btn" id="finishIntake" ${draft.lines.length ? "" : "disabled"}>Finish and sort</button>
  </div>`;
}

// Phone: who the food is from stays at the top of every intake screen, with
// what Seed has on file for them. Tapping it changes the donor or date.

function fromCard() {
  const d = donorById(draft.donor);
  return `<div class="card hit" id="changeDonor" role="button" tabindex="0">
    <div class="small muted">Who's it from?</div>
    <div class="row between"><div class="grow nm">${esc(donorName(d))}</div><span class="link" style="padding:0">Change</span></div>
    <div class="small muted">${esc(donorInfo(d) || "No address or contact on file")}</div>
    <div class="row between"><div class="small muted">${fmtDate(draft.date)}</div><button class="link small" style="padding:0" data-editdonor>Edit donor info</button></div></div>`;
}

function bindFrom(v) {
  const c = $("#changeDonor", v);
  if (!c) return;
  c.onclick = () => {
    Object.assign(pick, { changing: true, donor: draft.donor, q: donorName(donorById(draft.donor)), date: draft.date });
    drawIntake(true);
  };
  c.onkeydown = e => { if (e.key === "Enter" && e.target === c) c.onclick(); };
}

// Phone, step two: log each line. Where it goes is decided after, on Sort.

function intakePhone() {
  return `${strip("intake")}
  <h1>Intake</h1>
  ${fromCard()}
  <p class="sub">Log what came in. You'll sort it into the store, fridge boxes, and compost after.</p>
  <div class="btns">
    <button class="btn" data-scan>Scan barcodes</button>
    <button class="btn alt" data-addline>＋ One item</button>
  </div>
  ${usualChips()}
  <h2>This drop-off · ${lbNote(lineLbs(draft.lines))}</h2>
  <div class="card">${lineRows()}</div>
  ${intakeButtons()}`;
}

function usualChips() {
  const u = usualFor(draft.donor);
  return `${u.mine.length ? `<h2>Usual from ${esc(donorName(donorById(draft.donor)))}</h2><div class="chips usual">${u.mine.map(packPill).join("")}</div>` : ""}
    ${u.rest.length ? `<h2>${u.mine.length ? "Other common items" : "Common items"}</h2><div class="chips usual">${u.rest.map(packPill).join("")}</div>` : ""}`;
}

// Laptop: one page. Pick the donor at the top, add lines in the band below,
// and the list fills in under it.

function intakeDesk() {
  const d = draft && donorById(draft.donor);
  const typing = pick.q !== null && (!draft || pick.q !== "");
  const head = `${strip("intake")}
  <h1>New intake</h1>
  <div class="card desk-head">
    <div class="grow">
      <label class="f" for="donorQ" style="margin-top:0">Who's it from?</label>
      <input class="t" id="donorQ" placeholder="Business, nonprofit, or person" autocomplete="off" value="${esc(typing ? pick.q : donorName(d))}">
      <div id="donorHits">${typing ? donorHits() : ""}</div>
      <div class="row" style="gap:18px">${d ? `<button class="link small" data-editdonor>Edit donor info</button>` : ""}<a class="link small" href="#donors">All donors</a></div>
    </div>
    <div style="width:210px">
      <label class="f" for="intakeDate" style="margin-top:0">Date</label>
      <input class="t" type="date" id="intakeDate" max="${todayIso()}" value="${draft ? draft.date : pick.date || todayIso()}">
    </div>
  </div>`;
  if (!draft) return head + `<p class="small muted" style="margin:8px 2px">Pick who it's from, then add the food on this page. Logging an older drop-off? Change the date.</p>`;

  return head + `
  <div class="desk-intake">
    <div class="card"><div id="lineForm"></div></div>
    <div class="desk-split"><section>${usualChips()}</section><section>
      <h2>This drop-off · ${lbNote(lineLbs(draft.lines))}</h2>
      <div class="card">${draft.lines.length ? `<table class="tbl">
        <thead><tr><th>Item</th><th>How</th><th>Amount</th><th class="num">lb</th><th></th></tr></thead>
        <tbody>${draft.lines.map((l, i) => `<tr>
          <td><div class="row" style="gap:10px">${kindDot(l)}<div><b>${esc(l.item)}</b><div class="small muted">${esc(kindText(l))}</div></div></div></td>
          <td>${HOW[l.how]}</td>
          <td>${l.how === "weigh" ? "" : `${esc(amtText(l.unit, l.qty))}${l.per_pack ? ` of ${fmt(l.per_pack)}` : ""}${l.lb_per ? ` × ${fmt2(l.lb_per)} lb` : ""}`}</td>
          <td class="num">${l.lb_per ? `${l.how === "weigh" ? "" : "≈"}${fmt(lineLb(l))}` : NOWEIGHT}</td>
          <td class="num"><button class="x" data-del="${i}" aria-label="Remove">×</button></td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">Nothing logged yet. Add the first line above.</div>`}
      </div>
      ${intakeButtons()}
    </section></div>
  </div>`;
}

function bindIntake(v) {
  const dq = $("#donorQ", v);
  const hits = $("#donorHits", v);
  const dateIn = $("#intakeDate", v);

  // The laptop starts the intake as soon as a donor is picked.

  const choose = id => {
    pick.donor = id;
    if (wide()) {
      if (draft) draft.donor = id;
      else draft = { donor: id, date: dateIn.value || todayIso(), lines: [] };
      saveDraft();
      pick.q = null;
      lineDraft ??= newLine({ focus: "#itm" });
    } else {
      pick.q = donorName(donorById(id));
    }
    drawIntake();
  };
  const bindHits = () => {
    hits.querySelectorAll("[data-pick]").forEach(x => x.onclick = () => choose(x.dataset.pick));
    $("[data-newdonor]", hits)?.addEventListener("click", () => donorSheet((pick.q ?? "").trim(), d => choose(d.id)));
  };
  if (dq) {
    dq.oninput = () => {
      pick.q = dq.value;
      if (!wide()) pick.donor = null;
      hits.innerHTML = donorHits();
      bindHits();
      const st = $("#startIntake", v);
      if (st) st.disabled = !pick.donor;
    };
    bindHits();
    dateIn.onchange = () => {
      if (wide() && draft) { draft.date = dateIn.value || todayIso(); saveDraft(); }
      else pick.date = dateIn.value;
    };
  }

  $("#startIntake", v)?.addEventListener("click", () => {
    const date = dateIn.value || todayIso();
    if (draft) Object.assign(draft, { donor: pick.donor, date });
    else draft = { donor: pick.donor, date, lines: [] };
    pick.changing = false;
    saveDraft();
    drawIntake(true);
  });
  bindFrom(v);
  $("[data-editdonor]", v)?.addEventListener("click", e => {
    e.stopPropagation();
    donorSheet(donorById(draft.donor), () => { if (location.hash === "#intake") drawIntake(); });
  });

  $("[data-addline]", v)?.addEventListener("click", () => lineSheet());
  $("[data-scan]", v)?.addEventListener("click", () => lineSheet({ how: "scan" }));
  const lf = $("#lineForm", v);
  if (lf) lineForm(lf, (lineDraft ??= newLine()), false);

  v.querySelectorAll("[data-usual]").forEach(x => x.onclick = () => {
    const pre = pillFill(packOf(x));
    if (!lf) return lineSheet(pre);
    lineDraft = newLine({ ...pre, focus: pre.how === "weigh" ? "#lbIn" : "#qty" });
    drawIntake();
  });
  v.querySelectorAll("[data-del]").forEach(x => x.onclick = () => {
    draft.lines.splice(+x.dataset.del, 1);
    saveDraft();
    drawIntake();
  });
  $("#cancelIntake", v)?.addEventListener("click", cancelIntake);
  $("#finishIntake", v)?.addEventListener("click", e => finishIntake(e.target));
}

function endIntake() {
  draft = lineDraft = null;
  saveDraft();
  Object.assign(pick, { q: "", donor: null, date: "", changing: false });
}

function cancelIntake() {
  const n = draft.lines.length;
  if (!n) { endIntake(); return drawIntake(true); }
  openSheet(`<h1>Throw out this intake?</h1>
    <p class="sub">The ${n} line${n === 1 ? "" : "s"} you logged go away. Nothing was saved yet.</p>
    <div class="btns"><button class="btn alt" id="keepGoing">Keep logging</button><button class="btn clay" id="throwOut">Throw it out</button></div>`, s => {
    $("#keepGoing", s).onclick = closeSheet;
    $("#throwOut", s).onclick = () => { closeSheet(); endIntake(); drawIntake(true); };
  });
}

async function finishIntake(btn) {
  busy(btn, "Saving…");
  const lines = draft.lines.map(l => ({
    item: l.item, kind: l.kind, other_kind: l.kind === "other" ? l.other_kind : null,
    how: l.how, qty: l.qty, unit: l.unit, per_pack: l.per_pack ?? null, lb_per: l.lb_per ?? null, upc: l.upc ?? null,
  }));
  const { error } = await sb.rpc("save_intake", { p_date: draft.date, p_donor: draft.donor, p_lines: lines });
  if (error) {
    unbusy(btn, "Finish and sort");
    return toast(/fetch|network/i.test(error.message) ? "Can't reach Seed. Your lines are kept on this phone. Try again." : error.message);
  }
  const lb = lbNote(lineLbs(draft.lines));
  endIntake();
  toast(`Intake saved · ${lb}. Now sort it.`);
  location.hash = "#sort";
}


// ── one line ────────────────────────────────────────────────────────────────

// Scan: point the camera at a barcode, then say how many. Count: how many, with how many per pack
// and what one weighs if they know. Weigh: the whole lot on the scale. The form
// opens on whichever of Count or Weigh this phone used last.
//
// L.one is what one weighs and L.lot is the whole lot.

const usualHow = () => store.get("seed.how") === "weigh" ? "weigh" : "count";

function newLine(pre = {}) {
  return { item: "", kind: "", other_kind: "", how: usualHow(), qty: 1, unit: "each", customUnit: false, per_pack: "", one: newW(), lot: newW(), ...pre };
}

// Phone: the line form opens in a sheet, with the cursor where typing starts.
// A Bluetooth scanner types into whatever has it.

function lineSheet(pre = {}) {
  const L = newLine({ ...pre, quick: !!pre.item, from: pre.item });
  L.focus = L.how === "scan" ? "#upcIn" : L.item ? (L.how === "weigh" ? "#lbIn" : "#qty") : "#itm";
  openSheet("", b => lineForm(b, L, true));
}

function addLine(line) {
  draft.lines.push(line);
  saveDraft();
  toast(`Added ${lineText(line)}`);
}

// Draws the line form into box. The phone sheet closes after a line is added,
// except while scanning.

function lineForm(box, L, inSheet) {
  let cat = catalog();
  const total = () => L.how === "weigh" ? toLb(L.lot) || 0 : (+L.qty || 0) * (toLb(L.one, 4) || 0);
  const kindOk = () => L.kind && (L.kind !== "other" || L.other_kind.trim());
  const perOk = () => L.unit === "each" || !String(L.per_pack).trim() || +L.per_pack > 0;
  const oneOk = () => blankW(L.one) || toLb(L.one, 4) > 0;
  const ready = () => L.item && kindOk()
    && (L.how === "weigh" ? total() > 0 : +L.qty > 0 && L.unit.trim() && perOk() && oneOk());
  const addText = () => L.newUpc ? `Save and add ${amtText(L.unit, +L.qty || 0)}` : L.how === "weigh" ? `Add ${fmt(total())} lb` : total() ? `Add ≈${fmt(total())} lb` : `Add ${amtText(L.unit, +L.qty || 0)}`;

  // The weight they logged before for this item in this package. Leaves a
  // typed weight alone.

  const refill = () => { if (!L.one.typed) L.one = newW(knownLb(L.item, L.unit, L.unit === "each" ? null : +L.per_pack || null)); };
  const added = scanning => {
    if (scanning) Object.assign(L, newLine({ how: "scan", last: scanning }), { upc: null, newUpc: null, prod: null, fix: false });
    if (inSheet) {
      drawIntake();
      if (scanning) draw(box, "#upcIn"); else closeSheet();
      return;
    }
    if (scanning) L.focus = "#upcIn";
    if (!scanning) lineDraft = newLine({ how: L.how, focus: "#itm" });
    drawIntake();
  };

  const draw = (b, focus) => {
    cat = catalog();
    b.innerHTML = `<b class="formhead">${L.how === "scan" && !L.prod ? "Scan barcodes" : L.item ? esc(L.item) : "Add a line"}</b>
      <div class="seg" id="howSeg" style="margin-top:10px">${[["scan", "Scan"], ["count", "Count"], ["weigh", "Weigh"]].map(([k, t]) =>
        `<button data-v="${k}" class="${L.how === k ? "on" : ""}">${t}</button>`).join("")}</div>
      ${L.how === "scan" ? scanPanel(L, cat, ready(), addText()) : L.quick ? `${quickPanel(L, ready(), addText())}<button class="btn alt slim" id="editLine" style="margin-top:8px">Change details</button>`
        : itemPanel(L, cat, ready(), addText())}`;

    const refresh = () => {
      const ab = $("#addLine", b);
      if (!ab) return;
      ab.disabled = !ready();
      ab.textContent = addText();
    };
    const add = async () => {
      if (!ready() || add.busy) return;
      if (L.newUpc) {
        add.busy = true;
        const ok = await saveProduct();
        add.busy = false;
        if (!ok) return;
      }
      const line = L.how === "weigh"
        ? { item: L.item, kind: L.kind, how: "weigh", qty: toLb(L.lot), unit: "lb", lb_per: 1 }
        : { item: L.item, kind: L.kind, how: L.how, qty: +L.qty, unit: L.unit.trim(),
          per_pack: L.unit === "each" ? null : +L.per_pack || null, lb_per: toLb(L.one, 4) || null };
      if (L.kind === "other") line.other_kind = L.other_kind.trim();
      if (L.how === "scan") line.upc = L.upc;
      addLine(line);
      added(L.how === "scan" && lineText(line));
    };

    // A barcode Seed knows fills everything in and asks how many. A new one asks
    // what it is, once.

    const scanned = async upc => {
      if (L.upc) return;
      L.upc = upc;
      const p = await product(upc);
      if (p === undefined) { L.upc = null; return toast("Can't reach Seed. Use Count for now."); }
      if (p) {
        const per = p.per_pack ? Number(p.per_pack) : null;
        Object.assign(L, { prod: p, item: p.item, kind: p.kind, other_kind: p.other_kind ?? "", unit: p.unit, per_pack: per ? String(per) : "",
          qty: 1, one: newW(p.lb_per ?? knownLb(p.item, p.unit, per)) });
        return draw(b, "#qty");
      }
      Object.assign(L, { newUpc: upc, item: "", kind: "", other_kind: "", unit: "pkg", per_pack: "", qty: 1, one: newW(), found: "" });
      draw(b, "#itm");
      const hit = await lookUp(upc);
      if (hit && L.newUpc === upc && !L.item) {
        Object.assign(L, { item: hit.item, one: newW(hit.lb), found: hit.found, from: hit.item });
        draw(b);
      }
    };

    // Remembers what a barcode is. If someone else saved it first, theirs stays.

    const saveProduct = async () => {
      const upc = L.newUpc;
      const row = {
        item: L.item, kind: L.kind, other_kind: L.kind === "other" ? L.other_kind.trim() : null, unit: L.unit.trim(),
        per_pack: L.unit === "each" ? null : +L.per_pack || null, lb_per: toLb(L.one, 4) || null, found: L.found || null,
      };
      const btn = $("#addLine", b);
      busy(btn, "Saving…");
      const { error } = L.fix ? await sb.from("products").update(row).eq("upc", upc)
        : await sb.from("products").insert({ upc, ...row, created_by: state.me.id });
      if (error && !/duplicate|unique/i.test(error.message)) {
        unbusy(btn, addText());
        toast(why(error));
        return false;
      }
      if (error) delete food.products[upc];
      else food.products[upc] = { upc, ...row };
      return true;
    };
    $("#editLine", b)?.addEventListener("click", () => { L.quick = false; draw(b); });
    if ($("#upcIn", b)) bindScan(b, "upcIn", scanned);
    $("#scanAgain", b)?.addEventListener("click", () => {
      Object.assign(L, newLine({ how: "scan" }), { upc: null, newUpc: null, prod: null, fix: false });
      draw(b, "#upcIn");
    });
    $("#fixUpc", b)?.addEventListener("click", () => {
      Object.assign(L, { newUpc: L.upc, fix: true, found: L.prod.found ?? "", prod: null, from: L.item });
      draw(b, "#itm");
    });

    b.querySelectorAll("#howSeg button").forEach(x => x.onclick = () => {
      if (L.how === "scan") camOff();
      Object.assign(L, { how: x.dataset.v, newUpc: null, prod: null, quick: false, last: "" });
      if (L.how === "scan") L.qty = 1;
      else store.set("seed.how", L.how);
      draw(b, L.how === "scan" ? "#upcIn" : null);
    });
    const itm = $("#itm", b);
    if (itm) {
      itm.oninput = () => {
        L.item = itm.value.trim();
        if (L.how !== "scan") $(".formhead", b).textContent = L.item || "Add a line";
        hits();
        refresh();
      };
      itm.onchange = () => {
        L.item = itm.value.trim();
        const hit = !L.newUpc && cat.get(L.item.toLowerCase());
        if (!hit) return refresh();
        Object.assign(L, prefill(hit), { customUnit: false, from: hit.item });
        draw(b, L.how === "count" ? "#qty" : "#lbIn");
      };

      // Learned items under the name box. Tapping one fills in everything but
      // how many. A new barcode takes the details and stays a barcode.

      const hits = () => {
        const found = L.item === L.from ? [] : L.item || inSheet ? learnedHits(L.item) : [];
        const box2 = $("#itmHits", b);
        box2.innerHTML = found.map(packPill).join("");
        box2.querySelectorAll("[data-usual]").forEach(x => x.onclick = () => {
          const p = packOf(x);
          const pre = pillFill(p);
          if (L.newUpc) {
            pre.how = "scan";
            if (p.how === "weigh") Object.assign(pre, { unit: "pkg", per_pack: "" });
            if (L.one.a && !p.lb_per) delete pre.one;
          }
          Object.assign(L, pre, { customUnit: false, from: p.item, quick: inSheet && !L.newUpc });
          draw(b, L.how === "weigh" ? "#lbIn" : "#qty");
        });
      };
      hits();
    }
    b.querySelectorAll("#catChips button").forEach(x => x.onclick = () => {
      L.kind = x.dataset.v;
      draw(b, L.kind === "other" ? "#otherIn" : L.how === "weigh" ? "#lbIn" : "#qty");
    });
    const oi = $("#otherIn", b);
    if (oi) oi.oninput = () => { L.other_kind = oi.value; refresh(); };
    if ($("#lbIn", b)) bindWeight(b, "lbIn", L.lot, { input: refresh, redraw: () => draw(b, "#lbIn"), enter: add });
    b.querySelectorAll("[data-q]").forEach(x => x.onclick = () => { L.qty = Math.max(1, (+L.qty || 0) + +x.dataset.q); draw(b); });
    const q = $("#qty", b);
    if (q) {
      q.oninput = q.onchange = () => { L.qty = q.value; refresh(); };
      q.onkeydown = e => { if (e.key === "Enter") add(); };
    }
    const us = $("#unitSel", b);
    if (us) us.onchange = () => {
      L.customUnit = us.value === "+";
      L.unit = L.customUnit ? "" : us.value;
      refill();
      draw(b, L.customUnit ? "#unitNew" : null);
    };
    const un = $("#unitNew", b);
    if (un) {
      un.oninput = () => { L.unit = un.value; refresh(); };

      // A name that's already on the list, or a weight, goes to the right place.

      un.onchange = () => {
        const t = un.value.trim().toLowerCase();
        if (/^(lbs?|pounds?|oz|ounces?)$/.test(t)) {
          L.unit = "";
          toast("Use Weigh for pounds and ounces.");
          return draw(b, "#unitNew");
        }
        const known = Object.keys(UNITS).find(k => UNITS[k].includes(t));
        if (known) { Object.assign(L, { unit: known, customUnit: false }); draw(b); }
      };
    }
    const pp = $("#packIn2", b);
    if (pp) {
      pp.oninput = () => { L.per_pack = pp.value; refresh(); };
      pp.onchange = () => { if (!L.one.typed) { refill(); $("#perIn", b).value = L.one.a; refresh(); } };
      pp.onkeydown = e => { if (e.key === "Enter") { pp.onchange(); add(); } };
    }
    if ($("#perIn", b)) bindWeight(b, "perIn", L.one, { input: refresh, redraw: () => draw(b, "#perIn"), enter: add });
    $("#addLine", b)?.addEventListener("click", add);
    const f = focus && $(focus, b);
    if (f) { f.focus(); if (focus === "#qty") f.select(); }
  };
  draw(box, L.focus);
  delete L.focus;
}

function kindChips(L) {
  return `<label class="f">Kind of food</label>
    <div class="chips" id="catChips">${Object.entries(KIND).map(([k, c]) => `<button data-v="${k}" class="${L.kind === k ? "on" : ""}">${c.label}</button>`).join("")}</div>
    ${L.kind === "other" ? `<input class="t" id="otherIn" style="margin-top:8px" maxlength="40" placeholder="what kind is it?" value="${esc(L.other_kind)}" autocomplete="off">`
      : L.kind && KIND[L.kind].hint ? `<p class="small muted" style="margin:6px 2px 0">${KIND[L.kind].label}: ${KIND[L.kind].hint}</p>` : ""}`;
}

// Containers they've typed before are on the list with the usual ones.

function unitPicker(L, cat) {
  const mine = [...new Set([...[...cat.values()].map(e => e.unit), L.customUnit ? "" : L.unit])].filter(u => u && !(u in UNITS)).sort();
  return `<select class="t" id="unitSel" style="width:auto" aria-label="Container">${Object.entries(UNITS).filter(([k]) => k !== "lb").map(([k, u]) =>
      `<option value="${k}" ${!L.customUnit && L.unit === k ? "selected" : ""}>${u[1]}</option>`).join("")}
    ${mine.map(u => `<option value="${esc(u)}" ${!L.customUnit && L.unit === u ? "selected" : ""}>${esc(unitWord(u, 2))}</option>`).join("")}
    <option value="+" ${L.customUnit ? "selected" : ""}>＋ Other…</option></select>
    ${L.customUnit ? `<input class="t" id="unitNew" maxlength="20" placeholder="sleeve, bucket, rack…" value="${esc(L.unit)}" style="width:170px" autocomplete="off">` : ""}`;
}

function itemPanel(L, cat, ok, addText) {
  const one = L.unit === "each" || !L.unit.trim() ? "one" : `one ${esc(unitWord(L.unit, 1))}`;
  return `<div class="lf-grid"><div class="lf-what">
      <label class="f" for="itm">What is it?</label>
      <input class="t" id="itm" maxlength="80" placeholder="watermelon, apples, bagels…" value="${esc(L.item)}" autocomplete="off">
      <div class="chips usual" id="itmHits" style="margin-top:8px"></div>
    </div><div class="lf-kind">${kindChips(L)}</div>
    <div class="lf-how">${L.how === "weigh" ? `
      <label class="f" for="lbIn">Weight off the scale</label>
      <div class="row">
        ${weightBox("lbIn", L.lot)}
        <span class="small muted grow">the whole lot. Each part gets weighed when you sort it.</span>
      </div>` : `
      <label class="f" for="qty">How many</label>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <div class="step"><button data-q="-1" aria-label="One less">−</button><input id="qty" inputmode="decimal" value="${esc(L.qty)}"><button data-q="1" aria-label="One more">＋</button></div>
        ${unitPicker(L, cat)}
      </div>
      <div class="lf-more">${L.unit === "each" ? "" : `<div>
        <label class="f" for="packIn2">In each ${esc(L.unit.trim() ? unitWord(L.unit, 1) : "one")} <span class="muted">(optional)</span></label>
        <input class="t lbper" id="packIn2" inputmode="decimal" placeholder="24" value="${esc(L.per_pack)}" autocomplete="off"></div>`}
        <div><label class="f" for="perIn">What ${one} weighs <span class="muted">(optional)</span></label>${weightBox("perIn", L.one)}</div>
      </div>`}
    </div><div class="lf-add">
      <button class="btn" id="addLine" ${ok ? "" : "disabled"}>${esc(addText)}</button>
    </div></div>`;
}

// An item the app already knows. Everything's filled in but how much.

function quickPanel(L, ok, addText) {
  const known = [kindText(L), L.how === "weigh" ? "" : L.per_pack ? `${L.per_pack} per ${unitWord(L.unit, 1)}` : "",
    L.how === "weigh" ? "" : blankW(L.one) ? NOWEIGHT : `${fmt2(toLb(L.one, 4))} lb each`].filter(Boolean).join(" · ");
  return `<p class="small muted" style="margin:8px 2px 0">${esc(known)}</p>
    ${L.how === "weigh" ? `<label class="f" for="lbIn">Weight off the scale</label>${weightBox("lbIn", L.lot)}`
      : `<label class="f" for="qty">How many${L.unit === "each" ? "" : ` ${esc(unitWord(L.unit, 2))}`}</label>
      <div class="step" style="width:max-content"><button data-q="-1" aria-label="One less">−</button><input id="qty" inputmode="decimal" value="${esc(L.qty)}"><button data-q="1" aria-label="One more">＋</button></div>`}
    <div class="lf-add"><button class="btn" id="addLine" ${ok ? "" : "disabled"}>${esc(addText)}</button></div>`;
}

// Point at a barcode, then say how many. A barcode Seed hasn't logged asks what
// it is, once.

function scanPanel(L, cat, ok, addText) {
  const back = `<button class="btn alt slim" id="scanAgain" style="margin-top:8px">Scan a different one</button>`;
  if (L.newUpc) {
    return `<div class="note">${L.fix ? `Fix what barcode ${esc(L.newUpc)} is.` : `New barcode ${esc(L.newUpc)}. Tell the app what it is once, and it remembers.`}
        ${L.found ? `<br>The label says <b>${esc(L.found)}</b>. Check the name and weight.` : ""}</div>
      ${itemPanel(L, cat, ok, addText)}${back}`;
  }
  if (L.prod) {
    return `${quickPanel(L, ok, addText)}
      <div class="btns" style="margin-top:8px"><button class="btn alt slim" id="scanAgain">Scan a different one</button>
        <button class="btn alt slim" id="fixUpc">Not right? Fix it</button></div>`;
  }
  return `${L.last ? `<div class="note">Added <b>${esc(L.last)}</b>. Scan the next one.</div>` : `<div style="height:12px"></div>`}${scanBox("upcIn")}`;
}

// A barcode Seed has logged before. null = new to Seed, undefined = no signal.

async function product(upc) {
  if (upc in food.products) return food.products[upc];
  const { data, error } = await sb.from("products").select("*").eq("upc", upc).maybeSingle();
  if (error) return undefined;
  return (food.products[upc] = data);
}

// Open Food Facts is a free, open list of barcodes. It often knows the name
// and net weight, which saves typing. Only the barcode leaves the phone.

async function lookUp(upc) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4000);
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${upc}.json?fields=product_name,brands,quantity,product_quantity,product_quantity_unit`, { signal: stop.signal });
    if (!r.ok) return null;
    const p = (await r.json()).product;
    const name = p?.product_name?.trim();
    if (!name) return null;
    const n = Number(p.product_quantity);
    const per = { g: 1 / 453.6, ml: 1 / 453.6, kg: 2.2046, l: 2.2046, oz: 1 / 16, lb: 1 }[(p.product_quantity_unit || "g").toLowerCase()];
    const lb = n > 0 && per ? Math.round(n * per * 100) / 100 : null;
    const found = [p.brands?.split(",")[0]?.trim(), name, p.quantity].filter(Boolean).join(", ");
    return { item: name.slice(0, 80), lb, found: found.slice(0, 200) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}


// ── donors ──────────────────────────────────────────────────────────────────

// A new donor. Grant reports count food by organization, so the business or
// nonprofit name is required. A person giving on their own goes in by full name.
// Pass a donor instead of a typed name to edit it. An old donor known only by a
// contact name can be saved without the business name.

function donorSheet(from, after) {
  const old = typeof from === "string" ? null : from;
  const D = old ? Object.fromEntries(["org", "kind", "address", "contact", "reach"].map(k => [k, old[k] ?? ""]))
    : { org: from, kind: "", address: "", contact: "", reach: "" };
  const draw = b => {
    const person = D.kind === "Person";
    b.innerHTML = `<h1>${old ? "Edit donor" : "New donor"}</h1>
      <p class="sub">Grant reports count food by organization. Use the business or nonprofit name, not the person who dropped it off.</p>
      <label class="f" for="dOrg">${person ? "Person's full name" : "Business or nonprofit name"}</label>
      <input class="t" id="dOrg" maxlength="120" value="${esc(D.org)}" placeholder="${person ? "first and last name" : "the store, company, or nonprofit"}">
      <label class="f">What kind</label>
      <div class="chips" id="kindChips">${DONOR_KINDS.map(k => `<button data-v="${esc(k)}" class="${D.kind === k ? "on" : ""}">${esc(k)}</button>`).join("")}</div>
      <label class="f" for="dAddress">Store number or address</label>
      <input class="t" id="dAddress" maxlength="200" value="${esc(D.address)}" placeholder="e.g. store #12, Brainerd Rd">
      <label class="f" for="dContact">Contact person</label>
      <input class="t" id="dContact" maxlength="120" value="${esc(D.contact)}" placeholder="who drops it off, first and last name">
      <label class="f" for="dReach">Phone or email <span class="muted">(optional)</span></label>
      <input class="t" id="dReach" maxlength="200" value="${esc(D.reach)}">
      <div style="margin-top:16px"><button class="btn" id="saveDonor">Save donor</button></div>
      ${old ? `<div class="btns" style="margin-top:8px"><button class="btn alt slim" id="mergeDonor">Same as another donor?</button>
        <button class="btn alt slim" id="archDonor">${old.archived_at ? "Bring back" : "Archive"}</button></div>
        <p class="small muted" style="margin:8px 2px 0">${old.archived_at ? "Archived donors are left off the usual list." : "Archive a donor who's stopped giving. Their history stays."}</p>` : ""}`;
    const keep = () => ["org", "address", "contact", "reach"].forEach(k => (D[k] = $("#d" + k[0].toUpperCase() + k.slice(1), b).value.trim()));
    b.querySelectorAll("#kindChips button").forEach(x => x.onclick = () => { keep(); D.kind = D.kind === x.dataset.v ? "" : x.dataset.v; draw(b); });
    $("#saveDonor", b).onclick = async () => {
      keep();
      if (!D.org && !(old && !old.org?.trim() && D.contact)) return toast(person ? "Add the person's full name." : "Add the business or nonprofit name.");
      const same = D.org && food.donors.find(d => d !== old && [d.org, d.contact].some(s => s?.trim().toLowerCase() === D.org.toLowerCase()));
      if (same && old) return toast(`${donorName(same)} is already a donor. Use “Same as another donor?” to put them together.`);
      if (same) { closeSheet(); toast(`${donorName(same)} is already a donor`); return after(same); }
      const btn = $("#saveDonor", b);
      busy(btn, "Saving…");
      const row = {};
      for (const k of ["org", "kind", "address", "contact", "reach"]) row[k] = D[k] || null;
      if (old) {
        const { error } = await sb.from("donors").update(row).eq("id", old.id);
        if (error) { unbusy(btn, "Save donor"); return toast(why(error)); }
        Object.assign(old, row);
        closeSheet();
        toast("Donor saved");
        return after(old);
      }
      row.created_by = state.me.id;
      const { data, error } = await sb.from("donors").insert(row).select().single();
      if (error) { unbusy(btn, "Save donor"); return toast(why(error)); }
      food.donors.push(data);
      closeSheet();
      toast("Donor saved");
      after(data);
    };
    $("#mergeDonor", b)?.addEventListener("click", () => mergeSheet(old, after));
    $("#archDonor", b)?.addEventListener("click", async () => {
      const archived_at = old.archived_at ? null : todayIso();
      const { error } = await sb.from("donors").update({ archived_at }).eq("id", old.id);
      if (error) return toast(why(error));
      old.archived_at = archived_at;
      closeSheet();
      toast(archived_at ? `${donorName(old)} archived` : `${donorName(old)} is back on the list`);
      after(old);
    });
  };
  openSheet("", draw);
}

// Two names for the same donor. The one that was open is kept and gets the
// other's drop-offs, plus any details it was missing.

function mergeSheet(kept, after) {
  let other = null;
  let q = "";
  const drops = d => food.intakes.filter(i => i.donor_id === d.id).length;
  const draw = b => {
    if (other) {
      b.innerHTML = `<h1>Put them together?</h1>
        <p class="sub"><b>${esc(donorName(other))}</b> goes away. Its drop-offs move to <b>${esc(donorName(kept))}</b>, along with any details that one is missing. This can't be undone.</p>
        <div class="btns"><button class="btn alt" id="mgBack">Back</button><button class="btn clay" id="mgGo">Put together</button></div>`;
      $("#mgBack", b).onclick = () => { other = null; draw(b); };
      $("#mgGo", b).onclick = async e => {
        busy(e.target, "Saving…");
        const { error } = await sb.rpc("merge_donors", { p_keep: kept.id, p_other: other.id });
        if (error) { unbusy(e.target, "Put together"); return toast(why(error)); }
        if (draft?.donor === other.id) { draft.donor = kept.id; saveDraft(); }
        if (pick.donor === other.id) pick.donor = kept.id;
        try { await loadFood(["donors", "intakes", "waiting"]); } catch {}
        closeSheet();
        toast(`Now one donor: ${donorName(kept)}`);
        after(donorById(kept.id) ?? kept);
      };
      return;
    }
    b.innerHTML = `<h1>Same as another donor?</h1>
      <p class="sub">Pick the other name for ${esc(donorName(kept))}.</p>
      <input class="t" id="mgQ" placeholder="Search donors" autocomplete="off" value="${esc(q)}">
      <div id="mgList" style="margin-top:8px"></div>`;
    const list = () => {
      $("#mgList", b).innerHTML = donorSearch(q).filter(d => d.id !== kept.id).map(d => `<div class="line hit" data-mg="${d.id}">
        <div class="grow"><div class="nm">${esc(donorName(d))}</div><div class="small muted">${drops(d)} drop-off${drops(d) === 1 ? "" : "s"}</div></div></div>`).join("")
        || `<div class="empty">No other donor by that name.</div>`;
      b.querySelectorAll("[data-mg]").forEach(x => x.onclick = () => { other = donorById(x.dataset.mg); draw(b); });
    };
    $("#mgQ", b).oninput = e => { q = e.target.value; list(); };
    list();
  };
  openSheet("", draw);
}

const donorSearch = q => food.donors
  .filter(d => !q.trim() || [d.org, d.contact, d.address, d.reach, ...(d.aka ?? [])].some(s => s?.toLowerCase().includes(q.trim().toLowerCase())))
  .sort((a, b) => donorName(a).localeCompare(donorName(b)));

const donorInfo = d => [d?.kind, d?.address, d?.org?.trim() ? d.contact : "", d?.reach].filter(Boolean).join(" · ");

// Every donor, with what's on file. Tap one to edit it.

let donorQ = "";

async function donorsPage() {
  donorQ = "";
  await foodScreen(["donors", "intakes"], drawDonors);
}

function drawDonors(first) {
  const noOrg = food.donors.filter(d => !d.archived_at && !d.org?.trim()).length;
  (first ? show : paint)(`<h1>Donors</h1>
    <p class="sub">Tap a donor to edit, archive, or combine two names.</p>
    <div class="acts"><button class="btn" id="addDonor">＋ New donor</button></div>
    ${noOrg ? `<div class="note narrow">${noOrg} donor${noOrg === 1 ? " needs" : "s need"} a business name. Grant reports count food by organization.</div>` : ""}
    <input class="t narrow" id="dnQ" style="margin-top:12px" placeholder="Search name, address, contact" autocomplete="off" value="${esc(donorQ)}">
    <div id="dnList"></div>`, v => {
    const redraw = () => { if (location.hash === "#donors") drawDonors(); };
    const row = d => {
      const mine = food.intakes.filter(i => i.donor_id === d.id);
      const last = mine.map(i => i.on_date).sort().at(-1);
      return `<div class="line hit" data-donor="${d.id}" role="button" tabindex="0"><div class="grow">
        <div class="nm">${esc(donorName(d))}${d.org?.trim() ? "" : ` <span class="pill p-gold">needs business name</span>`}</div>
        <div class="small muted">${esc(donorInfo(d) || "No address or contact on file")}</div>
        <div class="small muted">${mine.length ? `${mine.length} drop-off${mine.length === 1 ? "" : "s"} · last ${fmtDate(last)}` : "No drop-offs yet"}</div></div>
        <span class="chev">›</span></div>`;
    };
    const list = () => {
      const hits = donorSearch(donorQ);
      const live = hits.filter(d => !d.archived_at), old = hits.filter(d => d.archived_at);
      $("#dnList", v).innerHTML = `<div class="card" style="margin-top:12px;max-width:720px">${live.map(row).join("") || `<div class="empty">${donorQ.trim() ? "Nobody by that name." : "No donors yet."}</div>`}</div>
        ${old.length ? `<h2>Archived</h2><div class="card" style="max-width:720px">${old.map(row).join("")}</div>` : ""}`;
      v.querySelectorAll("[data-donor]").forEach(x => {
        x.onclick = () => donorSheet(donorById(x.dataset.donor), redraw);
        x.onkeydown = e => { if (e.key === "Enter") x.onclick(); };
      });
    };
    $("#dnQ", v).oninput = e => { donorQ = e.target.value; list(); };
    $("#addDonor", v).onclick = () => donorSheet("", redraw);
    list();
  });
}


// ── sort ────────────────────────────────────────────────────────────────────

const NEED = { empty: 0, stale: 1, low: 2, stocked: 3 };
const MAPWORD = { empty: "empty", stale: "not checked lately", low: "low", stocked: "stocked" };

// The fridge map's public list, read the same way the map page reads it. A
// status older than the fridge's decay time counts as not checked lately.

async function loadFridges() {
  if (food.fridges && Date.now() - food.fridgesAt < 5 * 60e3) return food.fridges;
  const m = CFG.map;
  if (!m?.url) throw new Error("The fridge map isn't set up in config.js.");
  const get = async path => {
    const r = await fetch(`${m.url}/rest/v1/${path}`, { headers: { apikey: m.anonKey, Authorization: `Bearer ${m.anonKey}` } });
    if (!r.ok) throw new Error(`The fridge map answered ${r.status}.`);
    return r.json();
  };
  const [list, reports] = await Promise.all([
    get("fridges?active=eq.true&operational_status=neq.hidden&select=id,name,address,decay_hours"),
    get("latest_reports?select=fridge_id,status,created_at"),
  ]);
  const last = Object.fromEntries(reports.map(r => [r.fridge_id, r]));
  food.fridges = list.map(f => {
    const r = last[f.id];
    const fresh = r && r.status in NEED && Date.now() - Date.parse(r.created_at) < (f.decay_hours ?? 48) * 3600e3;
    return { id: f.id, name: f.name, addr: f.address ?? "", map: fresh ? r.status : "stale", at: r?.created_at ?? null };
  }).sort((a, b) => NEED[a.map] - NEED[b.map] || a.name.localeCompare(b.name));
  food.fridgesAt = Date.now();
  return food.fridges;
}

const fridgeName = id => food.fridges?.find(f => f.id === id)?.name ?? food.boxes.find(b => b.fridge_id === id)?.name ?? "a fridge";

function placeName(p) {
  if (p.to_kind === "compost") return "compost";
  if (p.to_kind === "spot") return food.spots.find(s => s.id === p.to_id)?.name ?? "a store spot";
  return `${fridgeName(p.to_id)} box`;
}

async function sort() {
  loadFridges().catch(() => {});
  await foodScreen(["donors", "waiting", "spots", "boxes"], drawSort);
}

// New food waits here until every pound or piece has a place.

function drawSort(first) {
  const w = food.waiting;
  const from = r => `${esc(donorName(donorById(r.donor_id)))} · ${fmtDate(r.on_date)}`;
  const went = r => r.parts.map(p => `${esc(amtText(r.unit, p.amt))} → ${esc(placeName(p))}`).join(" · ");
  const list = !w.length ? `<div class="card empty">Everything that came in has a place.</div>`
    : wide() ? `<div class="card"><table class="tbl">
      <thead><tr><th>Item</th><th>From</th><th class="num">Came in</th><th class="num">Left</th><th>Went so far</th><th></th></tr></thead>
      <tbody>${w.map(r => `<tr class="hit" data-sort="${r.id}">
        <td><div class="row" style="gap:10px">${kindDot(r)}<div><b>${esc(r.item)}</b><div class="small muted">${esc(kindText(r))}</div></div></div></td>
        <td class="small">${from(r)}</td><td class="num">${esc(amtText(r.unit, r.qty))}</td><td class="num"><b>${esc(amtText(r.unit, r.amt_left))}</b></td>
        <td class="small muted">${went(r) || "nothing yet"}</td>
        <td class="num"><button class="btn slim fit">Sort</button></td></tr>`).join("")}</tbody>
    </table></div>`
    : w.map(r => `<div class="card hit" data-sort="${r.id}">
      <div class="row between"><div class="grow"><b>${esc(r.item)}</b><div class="small muted">${from(r)}</div></div>
      <span class="pill p-gold">${esc(amtText(r.unit, r.amt_left))} left</span></div>
      <div class="bar" style="margin-top:8px"><i style="width:${(1 - r.amt_left / r.qty) * 100}%"></i></div>
      ${r.parts.length ? `<div class="small muted" style="margin-top:6px">${went(r)}</div>` : ""}</div>`).join("");
  (first ? show : paint)(`${strip("sort")}
    <h1>Sort it</h1>
    <p class="sub">Weigh or count each part as it goes to the store, a fridge box, or compost.</p>
    ${list}`, v => v.querySelectorAll("[data-sort]").forEach(x => x.onclick = () => splitSheet(+x.dataset.sort)));
}

// Seed's store spots that fit this kind of food come first.

function bestSpot(kind, not = null) {
  const live = food.spots.filter(s => !s.removed_at && s.id !== not);
  return (live.find(s => s.kinds?.includes(kind)) ?? live[0])?.id ?? "new";
}


// ── where food goes ─────────────────────────────────────────────────────────

// Sort and Move both send food to a store spot, a fridge box, or compost. P
// holds the choice. P.not and P.notSpot leave off the box or spot the food is
// already in.

const boxOut = fid => food.boxes.some(b => b.fridge_id === fid && b.state === "out");
const openFridges = P => (food.fridges ?? []).filter(f => !boxOut(f.id) && f.id !== P.not);

function newDest(kind, extra = {}) {
  return { dest: "store", spot: bestSpot(kind, extra.notSpot), newSpot: "", fridge: null, not: null, notSpot: null, error: "", amt: "", ...extra };
}

const destReady = P => (P.dest !== "store" || P.spot !== "new" || P.newSpot.trim())
  && (P.dest !== "box" || openFridges(P).some(f => f.id === P.fridge));

function destPicker(P, boxWord = "Fridge box", storeWord = "Our store") {
  return `<div class="seg dest" id="destSeg">
      <button data-v="store" class="${P.dest === "store" ? "on" : ""}">${storeWord}</button>
      <button data-v="box" class="${P.dest === "box" ? "on" : ""}">${boxWord}</button>
      <button data-v="compost" class="${P.dest === "compost" ? "on" : ""}">Compost</button>
    </div>
    <div id="destDetail" style="margin-top:10px">${destDetail(P)}</div>`;
}

function destDetail(P) {
  if (P.dest === "store") {
    const live = food.spots.filter(s => !s.removed_at && s.id !== P.notSpot);
    return `<select class="t" id="spotSel" aria-label="Which spot">${live.map(s => `<option value="${s.id}" ${s.id === P.spot ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
        <option value="new" ${P.spot === "new" ? "selected" : ""}>＋ New spot…</option></select>
      ${P.spot === "new" ? `<input class="t" id="newSpot" style="margin-top:8px" maxlength="60" placeholder="name the shelf, fridge, or bin" value="${esc(P.newSpot)}" autocomplete="off">` : ""}`;
  }
  if (P.dest === "box") {
    if (P.error) return `<p class="err" style="margin:0 2px">Can't load the fridge list. ${esc(P.error)}</p>`;
    if (!food.fridges) return `<p class="small muted" style="margin:0 2px">Loading the fridge list…</p>`;
    const list = openFridges(P);
    const away = food.fridges.filter(f => boxOut(f.id)).length;
    if (!list.some(f => f.id === P.fridge)) P.fridge = list[0]?.id ?? null;
    return `<select class="t" id="frSel" aria-label="Which fridge">${list.map(f =>
        `<option value="${f.id}" ${f.id === P.fridge ? "selected" : ""}>${esc(f.name)} · ${esc(f.addr)} · ${MAPWORD[f.map]}</option>`).join("")}</select>
      <p class="small muted" style="margin:6px 2px 0">Every fridge and blessing box on the map, emptiest first.${away ? ` ${away} with a box out for delivery ${away === 1 ? "isn't" : "aren't"} listed.` : ""}</p>`;
  }
  return `<p class="small muted" style="margin:0 2px">Goes in the compost bin until the compost partner picks it up. Counts toward food kept out of the landfill.</p>`;
}

// redraw(focus) draws the sheet again. check() rechecks its button.

function bindDest(b, P, redraw, check, isOpen) {
  b.querySelectorAll("#destSeg button").forEach(y => y.onclick = () => {
    P.dest = y.dataset.v;
    redraw("#partIn");
    if (P.dest === "box" && !food.fridges && !P.error) {
      loadFridges()
        .catch(e => { P.error = e.message; })
        .then(() => { if (isOpen() && P.dest === "box") redraw("#partIn"); });
    }
  });
  const ss = $("#spotSel", b);
  if (ss) ss.onchange = () => { P.spot = ss.value; redraw(P.spot === "new" ? "#newSpot" : "#partIn"); };
  const ns = $("#newSpot", b);
  if (ns) ns.oninput = () => { P.newSpot = ns.value; check(); };
  const fs = $("#frSel", b);
  if (fs) fs.onchange = () => { P.fridge = fs.value; check(); };
}

// Puts the choice in the database's terms. A new spot is made here, set up for
// the kind of food going into it.

async function destOf(P, kind) {
  if (P.dest === "compost") return { to: "compost", toId: null, name: null, addr: null };
  if (P.dest === "box") {
    const f = food.fridges.find(x => x.id === P.fridge);
    return { to: "box", toId: f.id, name: f.name, addr: f.addr };
  }
  if (P.spot === "new") {
    const kinds = kind in KIND && kind !== "other" ? [kind] : [];
    const { data, error } = await sb.from("spots").insert({ name: P.newSpot.trim(), kinds }).select().single();
    if (error) throw error;
    food.spots.push(data);
    Object.assign(P, { spot: data.id, newSpot: "" });
  }
  return { to: "spot", toId: P.spot, name: null, addr: null };
}

// One sheet open at a time. isOpen() tells a slow reply whether its sheet is
// still the one showing.

function sheetToken() {
  const me = {};
  sheetToken.open = me;
  return () => sheetToken.open === me && $("#sheet").classList.contains("show");
}


// ── sort sheet ──────────────────────────────────────────────────────────────

// Puts part of a line somewhere. Weighed lines take a weight off the scale,
// counted lines take a count. Weighed parts may read a little over what's
// left, because a second weigh never matches the first.

function splitSheet(id) {
  const row = food.waiting.find(x => x.id === id);
  if (!row) return;
  const L = { ...row, parts: [...row.parts], amt_left: Number(row.amt_left) };
  const P = newDest(L.kind);
  const open = sheetToken();
  const fits = () => partAmt(P, L.unit) > 0 && (L.unit === "lb" || +P.amt <= L.amt_left + 1e-9) && destReady(P);

  // After each change, the sheet shows it right away, then takes what's left
  // from the database. A line that's all sorted leaves to_sort, so the local
  // copy stays for the "All sorted" view.

  const sync = async local => {
    local();
    try {
      await loadFood(["waiting", "boxes"]);
      const fresh = food.waiting.find(w => w.id === L.id);
      if (fresh) Object.assign(L, { parts: fresh.parts, amt_left: Number(fresh.amt_left) });
      else L.amt_left = Math.min(0, L.amt_left);
    } catch {}
    if (location.hash === "#sort") drawSort();
    else tabs();
  };

  const draw = (b, focus) => {
    const rest = Math.max(0, L.amt_left);
    const next = food.waiting.find(w => w.id !== L.id);
    b.innerHTML = `<h1>${esc(L.item)}</h1>
      <p class="sub">${esc(donorName(donorById(L.donor_id)))} · ${esc(amtText(L.unit, L.qty))}${L.per_pack ? ` of ${fmt(L.per_pack)}` : ""} came in · <b>${esc(amtText(L.unit, rest))} left</b></p>
      ${L.parts.length ? `<div class="card" style="padding:4px 14px">${L.parts.map(p => `
        <div class="line"><div class="grow nm">${esc(placeName(p))}</div><b>${esc(amtText(L.unit, p.amt))}</b>
        <button class="x" data-undo="${p.id}" aria-label="Undo">×</button></div>`).join("")}</div>` : ""}
      ${rest > 0 ? `
      <label class="f">Where's this part going?</label>
      ${destPicker(P)}
      <label class="f" for="partIn">${L.unit === "lb" ? "Weight of this part" : "How many"}</label>
      <div class="row">
        ${partBox(P, L.unit, "partIn")}
        <button class="btn alt slim fit" id="restBtn" style="margin-left:auto">All the rest</button>
      </div>
      <div style="margin-top:14px"><button class="btn" id="putBtn" ${fits() ? "" : "disabled"}>Put it there</button></div>`
      : `<div class="note">All sorted ✓</div>
      <div class="btns">${next ? `<button class="btn alt" id="sDone">Done</button><button class="btn" id="sNext">Next: ${esc(next.item)}</button>`
        : `<button class="btn" id="sDone" style="grid-column:span 2">Done</button>`}</div>`}`;

    const check = () => { const pb = $("#putBtn", b); if (pb) pb.disabled = !fits(); };
    const put = async () => {
      if (!fits() || put.busy) return;
      put.busy = true;
      busy($("#putBtn", b), "Saving…");
      try {
        const { to, toId, name, addr } = await destOf(P, L.kind);
        const amt = partAmt(P, L.unit);
        const { data: ev, error } = await sb.rpc("sort_part", { p_line: L.id, p_to: to, p_to_id: toId, p_amt: amt, p_name: name, p_addr: addr });
        if (error) throw error;
        const part = { id: ev, to_kind: to, to_id: toId, amt };
        setPart(P, L.unit, 0);
        toast(`${amtText(L.unit, amt)} → ${placeName(part)}`);
        await sync(() => { L.parts.push(part); L.amt_left = round3(L.amt_left - amt); });
      } catch (e) {
        toast(why(e));
      }
      put.busy = false;
      if (open()) draw(b, "#partIn");
    };

    bindDest(b, P, f => draw(b, f), check, open);
    if ($("#partIn", b)) bindPart(b, P, L.unit, "partIn", check, () => draw(b, "#partIn"), put);
    $("#restBtn", b)?.addEventListener("click", () => { setPart(P, L.unit, round3(Math.max(0, L.amt_left))); draw(b); });
    $("#putBtn", b)?.addEventListener("click", put);
    b.querySelectorAll("[data-undo]").forEach(y => y.onclick = async () => {
      const p = L.parts.find(x => String(x.id) === y.dataset.undo);
      const { error } = await sb.rpc("undo_part", { p_event: p.id });
      if (error) return toast(why(error));
      toast("Taken back");
      await sync(() => { L.parts = L.parts.filter(x => x !== p); L.amt_left = round3(L.amt_left + Number(p.amt)); });
      if (open()) draw(b);
    });
    $("#sDone", b)?.addEventListener("click", closeSheet);
    $("#sNext", b)?.addEventListener("click", () => splitSheet(next.id));
    if (focus) $(focus, b)?.focus();
  };
  openSheet("", b => draw(b));
}
