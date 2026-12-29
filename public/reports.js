// Reports. Totals and charts for a date range, and the grant spreadsheets:
// six CSV files, or all of them as tabs in one Excel file. Everything on the
// page and in every download follows the same range.
//
// Loads after fridges.js and before app.js, and uses both earlier files.


// ── the range ───────────────────────────────────────────────────────────────

const RANGES = [["month", "This month"], ["lastmonth", "Last month"], ["lastq", "Last quarter"], ["year", "This year"], ["all", "All time"]];

// Date.UTC rolls month 0 back a year and day 0 back a month, which does the
// edge cases.

function quickRange(key) {
  const [y, m] = todayIso().split("-").map(Number);
  const iso = (yy, mm, dd) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  const q = Math.floor((m - 1) / 3);
  if (key === "month") return { key, from: iso(y, m, 1), to: iso(y, m + 1, 0) };
  if (key === "lastmonth") return { key, from: iso(y, m - 1, 1), to: iso(y, m, 0) };
  if (key === "lastq") return { key, from: iso(y, q * 3 - 2, 1), to: iso(y, q * 3 + 1, 0) };
  if (key === "year") return { key, from: iso(y, 1, 1), to: iso(y, 12, 31) };
  return { key: "all", from: "", to: "" };
}

let R = null;
const range = () => (R ??= quickRange("year"));
const shortDate = iso => new Date(iso + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const rangeText = () => range().from || range().to
  ? `${range().from ? shortDate(range().from) : "The start"} to ${range().to ? shortDate(range().to) : "today"}` : "All time";
const rangeSlug = () => range().from || range().to ? `${range().from || "start"}-to-${range().to || todayIso()}` : "all-time";


// ── loading ─────────────────────────────────────────────────────────────────

// Supabase answers 1000 rows at a time, so a year of rows comes in pages.

let PAGE = 1000;

async function pages(make) {
  const out = [];
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await make().range(at, at + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

const rep = { food: [], ledger: [], drops: [], pickups: [], visits: [], names: {} };
let totalsBy = "month";
let repAll = false;

async function loadReport() {
  const { from, to } = range();
  const span = q => (from ? q.gte("on_date", from) : q).lte("on_date", to || "9999-12-31");
  const [food, ledger, drops, pickups, visits, people] = await Promise.all([
    pages(() => span(sb.from("food_in").select("*")).order("line_id")),
    pages(() => span(sb.from("ledger").select("*")).order("id")),
    pages(() => span(sb.from("drops").select("*")).order("at")),
    pages(() => span(sb.from("pickups").select("*")).order("at")),
    pages(() => span(sb.from("visits").select("*")).order("on_date")),
    sb.from("people").select("id, name").then(r => { if (r.error) throw new Error(r.error.message); return r.data; }),
  ]);
  Object.assign(rep, { food, ledger, drops, pickups, visits, names: Object.fromEntries(people.map(p => [p.id, p.name])) });
}

async function reports() {
  const here = location.hash;
  show(`<p class="muted">Loading…</p>`);
  try {
    await loadReport();
  } catch {
    if (location.hash === here) failed("Check your signal and try again.", reports);
    return;
  }
  if (location.hash === here && state.me) drawReports(true);
}

async function setRange(next) {
  R = next;
  repAll = false;
  drawReports();
  $("#repBody").innerHTML = `<p class="muted">Loading…</p>`;
  try {
    await loadReport();
  } catch {
    return toast("Can't reach Seed. Check your signal.");
  }
  if (location.hash === "#reports") drawReports();
}


// ── shaping the rows ────────────────────────────────────────────────────────

const MEAL_LB = 1.2;
const r1 = n => Math.round(Number(n) * 10) / 10;
const num = v => v === null || v === undefined ? "" : r1(v);
const kindName = r => r.kind === "other" && r.other_kind ? `Other: ${r.other_kind}` : KIND[r.kind]?.label ?? r.kind;
const giverName = r => r.org?.trim() || r.contact?.trim() || "Not recorded";
const unitName = u => u === "lb" ? "lb" : unitWord(u, 2);
const seedTime = at => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const weekOf = iso => { const d = new Date(iso + "T12:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const monthOf = iso => new Date(iso + "T12:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
const sum = (rows, f) => rows.reduce((a, r) => a + Number(f(r) || 0), 0);
const groupSum = (rows, key, val) => rows.reduce((m, r) => (m[key(r)] = (m[key(r)] ?? 0) + Number(val(r) || 0), m), {});

// Intakes in the range, newest first, each with its lines.

function intakeList() {
  const m = new Map();
  for (const r of rep.food) {
    const x = m.get(r.intake_id) ?? { id: r.intake_id, on_date: r.on_date, donor: giverName(r), lines: [], lb: 0 };
    x.lines.push(r);
    x.lb += Number(r.lb ?? 0);
    m.set(r.intake_id, x);
  }
  return [...m.values()].sort((a, b) => b.on_date.localeCompare(a.on_date));
}

// Lines nobody has weighed, one per item and pack size. Weighing one fills in
// the rest.

function unweighed() {
  const m = new Map();
  for (const r of rep.food.filter(r => !hasLb(r))) {
    const k = `${r.item.trim().toLowerCase()}|${packKey(r.unit, r.per_pack)}`;
    const x = m.get(k) ?? { ...r, qty: 0, n: 0 };
    x.qty += Number(r.qty);
    x.n++;
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => a.item.localeCompare(b.item));
}

// Packages are anything counted in a container. Pieces are what was in them,
// for the lines that say how many per pack.

const packages = rows => sum(rows.filter(r => r.how !== "weigh" && r.unit !== "each"), r => r.qty);
const pieces = rows => sum(rows, r => r.pieces);

const composted = () => sum(rep.ledger.filter(e => e.to_kind === "compost"), e => e.lb);


// ── the spreadsheets ────────────────────────────────────────────────────────

// One row per intake line, with the full donor record and where it went.

function foodInRows() {
  return [["Date", "Donor", "Donor kind", "Store # or address", "Contact", "Item", "Kind of food", "Measured by", "Count", "Unit", "Per pack", "Pieces",
    "Pounds", "Pounds are", "To store (lb)", "To fridge boxes (lb)", "To compost (lb)", "Not sorted yet (lb)"],
    ...[...rep.food].sort((a, b) => a.on_date.localeCompare(b.on_date) || a.line_id - b.line_id).map(r => {
      const weighed = r.how === "weigh";
      return [r.on_date, giverName(r), r.donor_kind ?? "", r.address ?? "", r.org ? r.contact ?? "" : "", r.item, kindName(r),
        { weigh: "scale", count: "count", scan: "barcode", sheet: "spreadsheet" }[r.how],
        weighed ? "" : Number(r.qty), weighed ? "" : unitName(r.unit), num(r.per_pack), num(r.pieces), num(r.lb),
        !hasLb(r) ? NOWEIGHT : weighed ? "weighed" : r.how === "scan" ? "from barcode" : "estimated",
        num(r.lb_to_store), num(r.lb_to_boxes), num(r.lb_to_compost), num(r.lb_left)];
    })];
}

function movesRows() {
  return [["Date", "Item", "Kind of food", "From", "To", "Amount", "Unit", "Pounds", "Done by"],
    ...rep.ledger.map(e => [e.on_date, e.item, kindName(e), e.from_name ?? "", e.to_name ?? "", round3(Number(e.amt)), unitName(e.unit), num(e.lb), e.by_name ?? ""])];
}

function dropRows() {
  return [["Date", "Time", "Fridge or blessing box", "Address", "Item", "Kind of food", "Amount", "Unit", "Pounds", "Dropped off by", "Organization", "Fridge after"],
    ...rep.ledger.filter(e => e.to_kind === "fridge").map(e => [e.on_date, seedTime(e.drop_at ?? e.at), e.to_name ?? "", e.fridge_addr ?? "",
      e.item, kindName(e), round3(Number(e.amt)), unitName(e.unit), num(e.lb), e.by_name ?? "", e.drop_org ?? "", MAPPILL[e.drop_status]?.[0] ?? ""])];
}

function givenRows() {
  return [["Date", "Spot", "Item", "Kind of food", "Amount", "Unit", "Pounds", "How we know", "Done by"],
    ...rep.ledger.filter(e => e.to_kind === "clients").map(e => [e.on_date, e.from_name ?? "", e.item, kindName(e), round3(Number(e.amt)),
      unitName(e.unit), num(e.lb), e.how === "scan" ? "Scanned out" : "Recount", e.by_name ?? ""])];
}

// Food going into the bin, and the weighed pickups that empty it.

function compostRows() {
  const into = rep.ledger.filter(e => e.to_kind === "compost").map(e => [e.on_date, "Into the bin", e.item, kindName(e), num(e.lb), e.from_name ?? ""]);
  const out = rep.pickups.map(p => [p.on_date, "Picked up", "", "", r1(p.lb), p.who ?? ""]);
  return [["Date", "What happened", "Item", "Kind of food", "Pounds", "From or picked up by"], ...[...into, ...out].sort((a, b) => a[0].localeCompare(b[0]))];
}

// Counts only. Client names never leave the app.

function householdsRows() {
  return [["Date", "Appointments booked", "Households served", "Not marked done"],
    ...rep.visits.map(v => [v.on_date, Number(v.booked), Number(v.done), Number(v.booked) - Number(v.done)])];
}

// One row per month, week, or day that has anything in it.

function totalsRows() {
  const key = iso => totalsBy === "day" ? iso : totalsBy === "week" ? weekOf(iso) : iso.slice(0, 7);
  const label = k => totalsBy === "month" ? monthOf(k + "-01") : k;
  const kinds = Object.keys(KIND);
  const T = {};
  const at = iso => (T[key(iso)] ??= { intakes: new Set(), in: 0, kind: {}, store: 0, box: 0, compost: 0, given: 0, dropped: 0, drops: 0, sites: new Set(), hh: 0, food: [] });
  for (const r of rep.food) {
    const t = at(r.on_date);
    t.intakes.add(r.intake_id);
    t.food.push(r);
    t.in += Number(r.lb);
    t.kind[r.kind] = (t.kind[r.kind] ?? 0) + Number(r.lb);
  }
  for (const e of rep.ledger) {
    const t = at(e.on_date);
    if (e.from_kind === "line" && e.to_kind === "spot") t.store += Number(e.lb);
    if (e.from_kind === "line" && e.to_kind === "box") t.box += Number(e.lb);
    if (e.to_kind === "compost") t.compost += Number(e.lb);
    if (e.to_kind === "clients") t.given += Number(e.lb);
  }
  for (const d of rep.drops) {
    const t = at(d.on_date);
    t.dropped += Number(d.lb);
    t.drops++;
    t.sites.add(d.fridge_id);
  }
  for (const v of rep.visits) at(v.on_date).hh += Number(v.done);
  return [[{ month: "Month", week: "Week of", day: "Day" }[totalsBy], "Donor drop-offs", "lb in", ...kinds.map(k => `lb in: ${KIND[k].label}`),
    "lb sorted to the store", "lb sorted to fridge boxes", "lb composted", "lb given out at the store", "lb dropped at fridges",
    "Fridge drop-offs", "Fridges and blessing boxes served", "Households served",
    "Packages in", "Pieces in", "Lines with no weight yet"],
    ...Object.keys(T).sort().map(k => {
      const t = T[k];
      return [label(k), t.intakes.size, r1(t.in), ...kinds.map(c => r1(t.kind[c] ?? 0)), r1(t.store), r1(t.box), r1(t.compost),
        r1(t.given), r1(t.dropped), t.drops, t.sites.size, t.hh,
        r1(packages(t.food)), r1(pieces(t.food)), t.food.filter(r => !hasLb(r)).length];
    })];
}

const SHEETS = [
  { id: "in", name: "Food in", rows: foodInRows },
  { id: "moves", name: "Where it went", rows: movesRows },
  { id: "drops", name: "Fridge drop-offs", rows: dropRows },
  { id: "given", name: "Store given out", rows: givenRows },
  { id: "compost", name: "Compost", rows: compostRows },
  { id: "households", name: "Households served", rows: householdsRows },
  { id: "totals", name: "Totals", rows: totalsRows },
];
const sheetName = sh => sh.id === "totals" ? `Totals by ${totalsBy}` : sh.name;
const slugOf = t => t.toLowerCase().replace(/[^a-z0-9]+/g, "-");

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}

// A cell that starts like a formula is written as text, so a donor typed as
// "=something" can't run in Excel.

function csvCell(v) {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(sh) {
  const rows = sh.rows();
  saveFile(new Blob(["﻿" + rows.map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" }),
    `seed-${slugOf(sheetName(sh))}-${rangeSlug()}.csv`);
  toast(`Downloaded ${rows.length - 1} row${rows.length === 2 ? "" : "s"}`);
}

const rowCount = sh => { const n = sh.rows().length - 1; return `${n} row${n === 1 ? "" : "s"}`; };

function exportSheet() {
  const draw = b => {
    b.innerHTML = `<h1>Download spreadsheets</h1>
      <p class="sub">${rangeText()}</p>
      <div class="card" style="padding:0 14px">${SHEETS.map(sh => `
        <div class="line"><div class="grow"><div class="nm">${sh.name}</div><div class="small muted">${rowCount(sh)}</div>
          ${sh.id === "totals" ? `<div class="chips" id="byGroup" style="margin-top:6px">${["month", "week", "day"].map(g =>
            `<button data-v="${g}" class="${totalsBy === g ? "on" : ""}">By ${g}</button>`).join("")}</div>` : ""}</div>
          <button class="btn alt slim fit" data-dl="${sh.id}">Download</button></div>`).join("")}</div>
      <div style="margin-top:12px"><button class="btn" data-dl="xlsx">All of them in one Excel file</button></div>`;
    b.querySelectorAll("#byGroup button").forEach(y => y.onclick = () => { totalsBy = y.dataset.v; draw(b); });
    b.querySelectorAll("[data-dl]").forEach(y => y.onclick = () => {
      if (y.dataset.dl !== "xlsx") return downloadCsv(SHEETS.find(sh => sh.id === y.dataset.dl));
      saveFile(new Blob([xlsxBytes(SHEETS.map(sh => ({ name: sheetName(sh), rows: sh.rows() })))],
        { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `seed-food-${rangeSlug()}.xlsx`);
      toast("Downloaded the Excel file");
    });
  };
  openSheet("", draw);
}


// ── the Excel file ──────────────────────────────────────────────────────────

// A plain .xlsx: one tab per sheet, a bold frozen header row, and the parts
// stored in a zip without compression. No library needed.

function xlsxBytes(sheets) {
  const NS = "http://schemas.openxmlformats.org";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const x = v => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const col = i => { let s = ""; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const cell = (v, ref, hdr) => v === "" || v == null ? ""
    : typeof v === "number" ? `<c r="${ref}"><v>${v}</v></c>`
    : `<c r="${ref}" t="inlineStr"${hdr ? ' s="1"' : ""}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const sheetXml = rows => `${head}<worksheet xmlns="${NS}/spreadsheetml/2006/main">`
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols><col min="1" max="${Math.max(1, rows[0].length)}" width="20" customWidth="1"/></cols><sheetData>`
    + rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => cell(v, col(ci) + (ri + 1), ri === 0)).join("")}</row>`).join("")
    + "</sheetData></worksheet>";
  return zipStore([
    ["[Content_Types].xml", `${head}<Types xmlns="${NS}/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")
      + "</Types>"],
    ["_rels/.rels", `${head}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>`
      + sheets.map((s, i) => `<sheet name="${x(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>"],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${NS}/package/2006/relationships">`
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")
      + `<Relationship Id="rId${sheets.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${head}<styleSheet xmlns="${NS}/spreadsheetml/2006/main">`
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
      + "<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>"
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)]),
  ]);
}

const CRC_T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const v of b) c = CRC_T[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zipStore(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  for (const [name, text] of files) {
    const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}


// ── the page ────────────────────────────────────────────────────────────────

function bars(rows, color) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return rows.map(([label, lb]) => `
    <div style="padding:6px 0"><div class="row between small"><b>${label}</b><span>${fmt0(lb)} lb</span></div>
    <div class="bar"><i style="width:${(lb / max) * 100}%;${color ? `background:${color(label)}` : ""}"></i></div></div>`).join("");
}

// Laptop: totals across the top, three charts side by side, then the intake
// log and drop-offs as tables. Phone: the same sections stacked, as lists.

function drawReports(first) {
  const total = sum(rep.food, r => r.lb);
  const comp = composted();
  const dropped = sum(rep.drops, d => d.lb);
  const served = sum(rep.visits, v => v.done);
  const bare = rep.food.filter(r => !hasLb(r)).length;
  const none = `<div class="empty">Nothing in this range.</div>`;
  const log = intakeList();
  const shown = repAll ? log : log.slice(0, 10);
  const byMonth = groupSum(rep.food, r => r.on_date.slice(0, 7), r => r.lb);
  const byKind = groupSum(rep.food, r => r.kind, r => r.lb);
  const byDonor = groupSum(rep.food, giverName, r => r.lb);
  const byFridge = groupSum(rep.drops, d => d.fridge_name, d => d.lb);
  const drops = [...rep.drops].reverse();
  const who = d => esc(rep.names[d.by] ?? "");
  const when = d => `${fmtDate(d.on_date)} · ${seedTime(d.at)}`;

  const intakeLog = !log.length ? none
    : wide() ? `<table class="tbl">
      <thead><tr><th>Date</th><th>From</th><th class="num">Lines</th><th class="num">≈ lb</th></tr></thead>
      <tbody>${shown.map(x => `<tr class="hit" data-log="${x.id}">
        <td><b>${fmtDate(x.on_date)}</b></td><td class="${x.donor === "Not recorded" ? "muted" : ""}">${esc(x.donor)}</td>
        <td class="num">${x.lines.length}</td><td class="num">${x.lines.some(hasLb) ? fmt0(x.lb) : NOWEIGHT}</td></tr>`).join("")}</tbody></table>`
    : shown.map(x => `
      <div class="line hit" data-log="${x.id}"><div class="grow"><div class="nm">${fmtDate(x.on_date)}</div>
      <div class="small muted">${esc(x.donor)} · ${x.lines.length} line${x.lines.length === 1 ? "" : "s"}</div></div>
      <b>${x.lines.some(hasLb) ? `≈${fmt0(x.lb)} lb` : NOWEIGHT}</b></div>`).join("");
  const more = log.length > 10 ? `<button class="btn alt slim" id="repAll" style="margin-top:10px">${repAll ? "Show the latest 10" : `Show all ${log.length}`}</button>` : "";
  const dropList = !drops.length ? none
    : wide() ? `<table class="tbl">
      <thead><tr><th>When</th><th>Fridge or blessing box</th><th>Dropped off by</th><th class="num">lb</th></tr></thead>
      <tbody>${drops.map(d => `<tr><td>${when(d)}</td><td><b>${esc(d.fridge_name)}</b><div class="small muted">${esc(d.fridge_addr ?? "")}</div></td>
        <td>${who(d)}<div class="small muted">${esc(d.org ?? "")}</div></td><td class="num">${fmt(d.lb)}</td></tr>`).join("")}</tbody></table>`
    : drops.map(d => `<div class="line"><div class="grow"><div class="nm">${esc(d.fridge_name)}</div>
      <div class="small muted">${when(d)} · ${who(d)}${d.org ? `, ${esc(d.org)}` : ""}</div></div><b>${fmt(d.lb)} lb</b></div>`).join("");

  (first ? show : paint)(`
    <div class="rep-head"><div><h1>Rescued so far</h1>
      <p class="sub">${rangeText()} · ${log.length} drop-off${log.length === 1 ? "" : "s"} from donors</p></div>
      <button class="btn alt" id="export">Download spreadsheets</button></div>
    <div class="range">
      <div class="chips" id="rangeChips">${RANGES.map(([k, t]) => `<button data-range="${k}" class="${range().key === k ? "on" : ""}">${t}</button>`).join("")}</div>
      <div class="row range-dates"><input class="t" type="date" id="rFrom" value="${range().from}" aria-label="From"><span class="muted">to</span>
        <input class="t" type="date" id="rTo" value="${range().to}" aria-label="To"></div>
    </div>
    <div id="repBody">
    <div class="rep-stats">
      <div class="card"><div class="big">${fmt0(total)}</div><div class="lbl">lb rescued</div></div>
      <div class="card"><div class="big">${fmt0(Math.max(0, total - comp) / MEAL_LB)}</div><div class="lbl">meals at ${MEAL_LB} lb</div></div>
      <div class="card"><div class="big">${fmt0(served)}</div><div class="lbl">households served</div></div>
      <div class="card"><div class="big">${fmt0(comp)}</div><div class="lbl">lb composted</div></div>
      <div class="card"><div class="big">${fmt0(dropped)}</div><div class="lbl">lb dropped at fridges</div></div>
      <div class="card"><div class="big">${fmt0(packages(rep.food))}</div><div class="lbl">packages in</div></div>
      <div class="card"><div class="big">${fmt0(pieces(rep.food))}</div><div class="lbl">pieces in, where counted</div></div>
    </div>
    ${bare ? `<div class="note">${bare} line${bare === 1 ? " has" : "s have"} ${NOWEIGHT}, so the pounds run low.
      <button class="btn alt slim fit" id="addWeights" style="margin-top:8px">Add weights</button></div>` : ""}

    <div class="rep3"><section>
      <h2>By month</h2>
      <div class="card">${bars(Object.keys(byMonth).sort().map(m => [monthOf(m + "-01"), byMonth[m]])) || none}</div>
    </section><section>
      <h2>What came in</h2>
      <div class="card">${bars(Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, lb]) => [KIND[k]?.label ?? k, lb]),
        label => Object.values(KIND).find(c => c.label === label)?.color ?? "") || none}</div>
    </section><section>
      <h2>Where it came from</h2>
      <div class="card">${bars(Object.entries(byDonor).sort((a, b) => b[1] - a[1]).map(([n, lb]) => [esc(n), lb]),
        label => label === "Not recorded" ? "var(--line)" : "") || none}</div>
    </section></div>

    <h2>Intake log</h2>
    <div class="card">${intakeLog}${more}</div>

    <div class="rep-drops"><section>
      <h2>Fridge drop-offs</h2>
      <div class="card">${dropList}</div>
    </section><section>
      <h2>Pounds by fridge</h2>
      <div class="card">${Object.keys(byFridge).length ? bars(Object.entries(byFridge).sort((a, b) => b[1] - a[1]).map(([n, lb]) => [esc(n), lb])) : none}</div>
    </section></div>
    </div>`, v => {
    $("#export", v).onclick = exportSheet;
    $("#addWeights", v)?.addEventListener("click", () => weightsSheet());
    v.querySelectorAll("[data-range]").forEach(x => x.onclick = () => setRange(quickRange(x.dataset.range)));
    const rf = $("#rFrom", v), rt = $("#rTo", v);
    rf.onchange = rt.onchange = () => {
      const [from, to] = rf.value && rt.value && rf.value > rt.value ? [rt.value, rf.value] : [rf.value, rt.value];
      setRange({ key: from || to ? "custom" : "all", from, to });
    };
    $("#repAll", v)?.addEventListener("click", () => { repAll = !repAll; drawReports(); });
    v.querySelectorAll("[data-log]").forEach(x => x.onclick = () => logSheet(x.dataset.log));
  });
}

// Weigh one of each and type it. The pounds fill in for every line like it, and
// wherever that food went.

function weightsSheet() {
  const list = unweighed();
  if (!list.length) return closeSheet();
  const draw = b => {
    b.innerHTML = `<h1>Add weights</h1>
      <p class="sub">Weigh one, or read the label. It fills in every line like it.</p>
      <div class="card" style="padding:4px 14px">${list.map((r, i) => `<div class="line wide-qty">${kindDot(r)}
        <div class="grow"><div class="nm">${esc(r.item)}</div><div class="small muted">${esc(amtText(r.unit, r.qty))}${r.per_pack ? ` of ${fmt(r.per_pack)}` : ""} · 1 ${esc(r.unit === "each" ? "of them" : unitWord(r.unit, 1))} weighs</div></div>
        ${weightBox(`uw${i}`, (r.W ??= newW(0, "oz")))}<button class="btn slim fit" data-uw="${i}">Save</button></div>`).join("")}</div>
      <button class="btn alt" id="uwDone">Done</button>`;
    $("#uwDone", b).onclick = closeSheet;
    list.forEach((r, i) => {
      const btn = $(`[data-uw="${i}"]`, b);
      bindWeight(b, `uw${i}`, r.W, { redraw: () => draw(b), enter: () => btn.click() });
      btn.onclick = async () => {
        const lb = toLb(r.W, 4);
        if (!(lb > 0)) return toast(`Type what one weighs.`);
        busy(btn, "Saving…");
        const { error } = await sb.rpc("set_weight", { p_line: r.line_id, p_lb_per: lb });
        if (error) { unbusy(btn, "Save"); return toast(why(error)); }
        toast(`${r.item} · ${fmt2(lb)} lb each`);
        list.splice(i, 1);
        try { await loadReport(); } catch {}
        if (location.hash === "#reports") drawReports();
        if (list.length) draw(b); else closeSheet();
      };
    });
  };
  openSheet("", draw);
}

function logSheet(id) {
  const x = intakeList().find(i => String(i.id) === id);
  openSheet(`<h1>${fmtDate(x.on_date)}</h1>
    <p class="sub">${esc(x.donor)} · ${lbNote(x.lines, fmt0)}</p>
    <div class="card" style="padding:4px 14px">${x.lines.map(l => `
      <div class="line">${kindDot(l)}
      <div class="grow"><div class="nm">${esc(lineText({ ...l, qty: Number(l.qty) }))}</div><div class="small muted">${esc(kindName(l))} · ${HOW[l.how]}${l.per_pack ? ` · ${fmt(l.per_pack)} per ${esc(unitWord(l.unit, 1))}` : ""}</div></div>
      <span class="small muted">${lbOne(l)}</span></div>`).join("")}</div>`);
}
