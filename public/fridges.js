// Fridges and Drop-off. Fridges is where boxes get packed, fixed, and marked
// ready, and where the compost bin gets closed out. Drop-off takes ready boxes
// out and closes each one at its fridge or blessing box.
//
// Nothing here writes to the fridge map. A closed drop is saved in Seed's app
// only, and its map_posted_at stays empty.
//
// Loads after intake.js and before app.js, and uses both.


// ── shared ──────────────────────────────────────────────────────────────────

const BOXST = { packing: ["Packing", "p-gray"], ready: ["Ready", "p-green"], out: ["Out for delivery", "p-blue"] };
const MAPPILL = { empty: ["Empty", "p-clay"], low: ["Low", "p-gold"], stocked: ["Stocked", "p-green"], stale: ["Not checked lately", "p-gray"] };

function agoText(at) {
  if (!at) return "no reports yet";
  const h = (Date.now() - Date.parse(at)) / 3600e3;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))}m ago` : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`;
}

const fridgeOf = id => food.fridges?.find(f => f.id === id);
const mapLine = f => f ? `Map: <span class="pill ${MAPPILL[f.map][1]}">${MAPPILL[f.map][0]}</span> · ${agoText(f.at)}` : "";
const byNeed = (a, b) => (NEED[fridgeOf(a.fridge_id)?.map] ?? 9) - (NEED[fridgeOf(b.fridge_id)?.map] ?? 9) || a.name.localeCompare(b.name);

const stockAt = (place, id) => food.stock
  .filter(s => s.place === place && (s.place_id ?? null) === (id ?? null))
  .sort((a, b) => a.item.localeCompare(b.item));
const stockLb = rows => rows.reduce((a, s) => a + Number(s.lb), 0);
const stockText = s => `${amtText(s.unit, Number(s.amt))} ${s.item.toLowerCase()}`;
const stockRows = rows => rows.map(s => `<div class="row between small" style="padding:2px 0">
  <span>${esc(stockText(s))}</span><span class="muted">${lbOne(s)}</span></div>`).join("");

// Amounts typed into a box but not saved yet, so a redraw keeps them.

let typed = {};
const typedKey = (id, s) => `${id}|${s.key}|${s.unit}`;

// The amount box on a store spot or fridge box row. Weighed food takes any
// weight unit, and typed holds its W. Counted food holds the text.

function qtyBox(id, s, i) {
  const t = typed[typedKey(id, s)];
  const had = String(round3(Number(s.amt)));
  if (s.unit === "lb") return weightBox(`q${i}`, t ?? { ...newW(), a: had }, `data-i="${i}" aria-label="How much ${esc(s.item)}"`);
  return `<input class="t qin" data-i="${i}" inputmode="decimal" value="${esc(t ?? had)}" aria-label="How many ${esc(s.item)}">
        <span class="small muted unit">${s.unit === "each" ? "" : esc(unitWord(s.unit, 2))}</span>`;
}

function bindQty(v, id, rows, redraw) {
  rows.forEach((s, i) => {
    const el = $(`[data-i="${i}"]`, v);
    if (!el) return;
    const k = typedKey(id, s);
    if (s.unit !== "lb") { el.oninput = () => { typed[k] = el.value; }; return; }
    const W = typed[k] ?? { ...newW(), a: el.value };
    bindWeight(v, `q${i}`, W, { input: () => { typed[k] = W; }, redraw: () => { typed[k] = W; redraw(); } });
  });
}

// null = nothing typed, NaN = not a number. A weight only shown in another
// unit still counts as unchanged.

function typedAmt(id, s) {
  const t = typed[typedKey(id, s)];
  if (t === undefined) return null;
  if (s.unit !== "lb") return t.trim() === "" ? NaN : Number(t.trim());
  return !t.typed ? null : blankW(t) ? NaN : toLb(t);
}

let trip = null;
let dropPick = null;

function forgetTrip() {
  trip = dropPick = null;
  typed = {};
}

async function reload(keys) {
  try { await loadFood(keys); return true; } catch { return false; }
}


// ── fridges ─────────────────────────────────────────────────────────────────

async function fridges() {
  withMap("#fridges", () => drawFridges());
  await foodScreen(["boxes", "stock", "pickups"], drawFridges);
}

function drawFridges(first) {
  const boxes = food.boxes.filter(b => b.state !== "packing" || stockAt("box", b.fridge_id).length).sort(byNeed);
  const bin = stockAt("compost", null);
  const last = food.pickups[0];
  (first ? show : paint)(`<h1>Fridges</h1>
    <p class="sub">Overstock goes out in a box for a fridge or blessing box. Open one to pack its box, fix amounts, or mark it ready.</p>
    <div class="acts"><button class="btn alt" id="packBox">＋ Pack a box</button></div>
    <h2>Boxes</h2>
    <div class="grid">${boxes.map(b => {
      const rows = stockAt("box", b.fridge_id);
      const st = BOXST[b.state];
      const f = fridgeOf(b.fridge_id);
      return `<a class="card hit" href="#fridge-${b.fridge_id}">
        <div class="row between"><div class="grow"><b>${esc(b.name)}</b>
          <div class="small muted">${esc(b.addr ?? "")}</div>
          ${f ? `<div class="small muted">${mapLine(f)}</div>` : ""}</div>
          <span class="pill ${st[1]}">${st[0]}</span><span class="chev">›</span></div>
        <div style="margin:8px 0">${stockRows(rows)}</div>
        <b>${lbNote(rows)}</b></a>`;
    }).join("") || `<div class="card empty">No boxes packed. Sort new food to a fridge box, or pack one here.</div>`}
    <div class="card bin">
      <div class="row between"><div class="grow"><b>Compost bin</b><div class="small muted">Staff only · never goes to the map</div></div>
        <span class="pill p-gray">${bin.length ? "waiting" : "empty"}</span></div>
      <div style="margin:8px 0">${bin.length ? stockRows(bin) : `<div class="small muted">Nothing waiting.</div>`}</div>
      <div class="row between"><b>${lbNote(bin)}</b>
        <button class="btn slim fit" id="pickedUp" ${bin.length ? "" : "disabled"}>Picked up</button></div>
      ${last ? `<p class="small muted" style="margin:8px 0 0">Last pickup ${fmtDate(last.on_date)} · ${fmt(last.lb)} lb${last.who ? ` · ${esc(last.who)}` : ""}</p>` : ""}
    </div></div>`, v => {
    $("#packBox", v).onclick = packSheet;
    $("#pickedUp", v).onclick = compostSheet;
  });
}

// Starts a box for a fridge that doesn't have one going. Emptiest first.

async function packSheet() {
  const open = sheetToken();
  openSheet(`<h1>Pack a box</h1><p class="sub">Loading the fridge list…</p>`);
  let list;
  try { list = await loadFridges(); } catch (e) {
    if (open()) $("#sheetBody").innerHTML = `<h1>Pack a box</h1><p class="err">Can't load the fridge list. ${esc(e.message)}</p>`;
    return;
  }
  if (!open()) return;
  const busyNow = new Set([...food.stock.filter(s => s.place === "box").map(s => s.place_id), ...food.boxes.filter(b => b.state !== "packing").map(b => b.fridge_id)]);
  const free = list.filter(f => !busyNow.has(f.id));
  $("#sheetBody").innerHTML = `<h1>Pack a box</h1>
    <p class="sub">Who's it for? Emptiest on the map first.</p>
    <div class="card" style="padding:4px 14px">${free.map(f => `
      <div class="line hit" data-packfor="${f.id}"><div class="grow"><div class="nm">${esc(f.name)}</div><div class="small muted">${esc(f.addr)}</div></div>
      <span class="pill ${MAPPILL[f.map][1]}">${MAPPILL[f.map][0]}</span></div>`).join("") || `<div class="empty">Every fridge has a box going.</div>`}</div>`;
  $("#sheetBody").querySelectorAll("[data-packfor]").forEach(x => x.onclick = () => { closeSheet(); location.hash = `#fridge-${x.dataset.packfor}`; });
}

function compostSheet() {
  const bin = stockAt("compost", null);
  const est = stockLb(bin);
  const W = newW(est);
  const past = [...new Set(food.pickups.map(p => p.who).filter(Boolean))];
  openSheet(`<h1>Compost picked up</h1>
    <p class="sub">Logs it for the landfill numbers. Nothing goes to the map.</p>
    <label class="f" for="cLb">Weight</label>
    <div class="row" id="cWt"></div>
    <p class="small muted" style="margin:6px 2px 0">${est ? `${lbNote(bin)}, estimated. Weigh it if you can.` : "Nothing in the bin has a weight yet, so weigh it."}</p>
    <label class="f" for="cWho">Who picked it up <span class="muted">(optional)</span></label>
    <input class="t" id="cWho" list="cWhoList" maxlength="80" autocomplete="off" placeholder="compost partner" value="${esc(past[0] ?? "")}">
    <datalist id="cWhoList">${past.map(p => `<option value="${esc(p)}">`).join("")}</datalist>
    <div style="margin-top:16px"><button class="btn" id="cGo">Close out compost</button></div>`, s => {
    W.a = est ? String(Math.round(est * 10) / 10) : "";
    const drawW = () => {
      $("#cWt", s).innerHTML = weightBox("cLb", W);
      bindWeight(s, "cLb", W, { redraw: drawW });
    };
    drawW();
    $("#cGo", s).onclick = async () => {
      const lb = blankW(W) ? null : toLb(W);
      if (lb === null ? !est : !(lb >= 0)) return toast("Type what the bin weighs.");
      busy($("#cGo", s), "Saving…");
      const { error } = await sb.rpc("compost_pickup", { p_lb: lb, p_who: $("#cWho", s).value.trim() || null });
      if (error) { unbusy($("#cGo", s), "Close out compost"); return toast(why(error)); }
      closeSheet();
      toast(`Compost logged · ${fmt(lb ?? est)} lb`);
      await reload(["stock", "pickups"]);
      if (location.hash === "#fridges") drawFridges();
    };
  });
}


// ── one fridge's box ────────────────────────────────────────────────────────

// Pack it from the store, fix amounts, move food out, mark it ready. A box out
// for delivery is in a car, so it can't change until the drop closes.

async function fridgePage() {
  const here = location.hash;
  const id = here.slice("#fridge-".length);
  withMap(here, () => drawFridge(id));
  await foodScreen(["boxes", "stock", "spots"], first => drawFridge(id, first));
}

function drawFridge(id, first) {
  const box = food.boxes.find(b => b.fridge_id === id);
  const f = fridgeOf(id);
  const name = box?.name ?? f?.name;
  const draw = first ? show : paint;
  if (!name) {
    return draw(`<a href="#fridges" class="back">‹ Fridges</a>
      <h1>${food.fridges ? "Not on the map" : "Loading…"}</h1>
      <p class="sub">${food.fridges ? "This fridge isn't on the fridge map now." : "Getting this fridge from the map."}</p>`);
  }
  const addr = box?.addr ?? f?.addr ?? "";
  const state = box?.state ?? "packing";
  const rows = stockAt("box", id);
  const st = BOXST[state];
  draw(`<a href="#fridges" class="back">‹ Fridges</a>
    <h1>${esc(name)}</h1>
    <p class="sub">${esc(addr)}${f ? ` · ${mapLine(f)}` : ""}</p>
    <div class="row between narrow" style="margin:0 0 10px">
      <div class="row" style="gap:8px"><b>Box</b><span class="pill ${st[1]}">${st[0]}</span><span class="muted">${lbNote(rows)}</span></div>
      ${state === "packing" ? `<button class="btn slim fit" id="markReady" ${rows.length ? "" : "disabled"}>Mark ready</button>`
        : state === "ready" ? `<button class="btn alt slim fit" id="unready">Back to packing</button>` : ""}
    </div>
    ${state === "out" ? `<div class="card narrow">${stockRows(rows)}</div>
      <p class="small muted narrow" style="margin:8px 2px">Out with a driver. It opens back up when the drop-off closes.</p>` : `
    <div class="card narrow">${rows.length ? rows.map((s, i) => `
      <div class="line${s.unit === "lb" ? " wide-qty" : ""}">${kindDot(s)}<div class="grow nm">${esc(s.item)}</div>
        ${qtyBox(id, s, i)}
        <button class="btn alt slim fit" data-move="${i}">Move</button></div>`).join("")
      : `<div class="empty">Nothing packed yet. Add food from the store, or sort new food here from Intake.</div>`}</div>
    <div class="btns acts" style="margin-top:8px">
      <button class="btn alt" id="addFrom" ${rows.length ? "" : 'style="grid-column:span 2"'}>＋ Add from the store</button>
      ${rows.length ? `<button class="btn" id="saveBox">Save box</button>` : ""}
    </div>
    ${rows.length ? `<p class="small muted narrow" style="margin:8px 2px">Type to fix an amount, then Save box. Move takes food back to the store, to another fridge, or to compost.</p>` : ""}`}`, v => {
    const after = async msg => {
      toast(msg);
      await reload(["boxes", "stock"]);
      if (location.hash === `#fridge-${id}`) drawFridge(id);
    };
    const setState = async (to, msg) => {
      const { error } = await sb.rpc("set_box", { p_fridge: id, p_state: to });
      if (error) return toast(why(error));
      after(msg);
    };
    $("#markReady", v)?.addEventListener("click", () => setState("ready", "Box ready for pickup"));
    $("#unready", v)?.addEventListener("click", () => setState("packing", "Box back to packing"));
    bindQty(v, id, rows, () => drawFridge(id));
    v.querySelectorAll("[data-move]").forEach(x => x.onclick = () =>
      moveSheet({ kind: "box", id }, rows[+x.dataset.move], () => { if (location.hash === `#fridge-${id}`) drawFridge(id); }));
    $("#addFrom", v)?.addEventListener("click", () => addFromSheet(id, name, addr));
    $("#saveBox", v)?.addEventListener("click", async e => {
      const counts = [];
      for (const s of rows) {
        const amt = typedAmt(id, s);
        if (amt === null) continue;
        if (!(amt >= 0)) return toast(`Type a number for ${s.item}.`);
        if (amt !== round3(Number(s.amt))) counts.push({ item: s.item, unit: s.unit, amt });
      }
      if (!counts.length) return toast("Nothing changed.");
      busy(e.target, "Saving…");
      const { error } = await sb.rpc("save_count", { p_place: "box", p_id: id, p_counts: counts });
      if (error) { unbusy(e.target, "Save box"); return toast(why(error)); }
      rows.forEach(s => delete typed[typedKey(id, s)]);
      after("Box saved");
    });
  });
}

// Takes food out of a box or a store spot: to a spot, a fridge box, or
// compost. after() redraws the page it was opened from.

function moveSheet(src, s, after) {
  const fromBox = src.kind === "box";
  const P = newDest(s.kind, fromBox ? { not: src.id } : { notSpot: src.id });
  const open = sheetToken();
  const have = round3(Number(s.amt));
  const fits = () => partAmt(P, s.unit) > 0 && (s.unit === "lb" || +P.amt <= have) && destReady(P);
  const draw = (b, focus) => {
    b.innerHTML = `<h1>Move ${esc(s.item.toLowerCase())}</h1>
      <p class="sub">${esc(amtText(s.unit, have))} ${fromBox ? "in this box" : "here"}</p>
      <label class="f">Where to?</label>
      ${fromBox ? destPicker(P, "Another fridge") : destPicker(P, "Fridge box", "Another spot")}
      <label class="f" for="partIn">${s.unit === "lb" ? "Weight" : "How many"}</label>
      <div class="row">
        ${partBox(P, s.unit, "partIn")}
        <button class="btn alt slim fit" id="allBtn" style="margin-left:auto">All of it</button>
      </div>
      <div style="margin-top:14px"><button class="btn" id="moveBtn" ${fits() ? "" : "disabled"}>Move it</button></div>`;
    const check = () => { $("#moveBtn", b).disabled = !fits(); };
    bindDest(b, P, f => draw(b, f), check, open);
    bindPart(b, P, s.unit, "partIn", check, () => draw(b, "#partIn"), () => $("#moveBtn", b).click());
    $("#allBtn", b).onclick = () => { setPart(P, s.unit, have); draw(b); };
    $("#moveBtn", b).onclick = async () => {
      if (!fits()) return;
      busy($("#moveBtn", b), "Moving…");
      try {
        const { to, toId, name, addr } = await destOf(P, s.kind);
        const amt = partAmt(P, s.unit);
        const { error } = await sb.rpc("move_food", {
          p_from: src.kind, p_from_id: src.id, p_item: s.item, p_unit: s.unit,
          p_to: to, p_to_id: toId, p_amt: amt, p_name: name, p_addr: addr,
        });
        if (error) throw error;
        delete typed[typedKey(src.id, s)];
        closeSheet();
        toast(`${amtText(s.unit, amt)} ${s.item.toLowerCase()} → ${placeName({ to_kind: to, to_id: toId })}`);
        await reload(["boxes", "stock"]);
        after();
      } catch (e) {
        toast(why(e));
        if (open()) draw(b);
      }
    };
    if (focus) $(focus, b)?.focus();
  };
  openSheet("", b => draw(b, "#partIn"));
}

// Pulls food off the store shelves into this box. Stays open for the next item.

function addFromSheet(fid, name, addr) {
  const P = { pick: null, amt: "" };
  const draw = b => {
    if (!P.pick) {
      const spots = food.spots.filter(sp => !sp.removed_at && stockAt("spot", sp.id).length);
      b.innerHTML = `<h1>Add from the store</h1>
        <p class="sub">What's going in the ${esc(name)} box?</p>
        ${spots.map(sp => `<label class="f">${esc(sp.name)}</label>
          <div class="card" style="padding:0 14px;margin:0">${stockAt("spot", sp.id).map((s, i) => `
            <div class="line hit" data-pk="${sp.id}|${i}"><div class="grow nm">${esc(s.item)}</div><span class="muted">${esc(amtText(s.unit, Number(s.amt)))}</span></div>`).join("")}</div>`).join("")
          || `<div class="empty">The store shelves are empty.</div>`}
        <div style="margin-top:14px"><button class="btn" id="pkDone">Done</button></div>`;
      b.querySelectorAll("[data-pk]").forEach(y => y.onclick = () => {
        const [sid, i] = y.dataset.pk.split("|");
        P.pick = { sid, s: stockAt("spot", sid)[+i] };
        draw(b);
      });
      $("#pkDone", b).onclick = closeSheet;
      return;
    }
    const { sid, s } = P.pick;
    const have = round3(Number(s.amt));
    const fits = () => partAmt(P, s.unit) > 0 && (s.unit === "lb" || +P.amt <= have);
    b.innerHTML = `<h1>${esc(s.item)}</h1>
      <p class="sub">${esc(food.spots.find(sp => sp.id === sid)?.name ?? "")} · ${esc(amtText(s.unit, have))} there</p>
      <label class="f" for="packIn">${s.unit === "lb" ? "Weight going in" : "How many"}</label>
      <div class="row">
        ${partBox(P, s.unit, "packIn")}
        <button class="btn alt slim fit" id="allBtn" style="margin-left:auto">All of it</button>
      </div>
      <div class="btns" style="margin-top:14px"><button class="btn alt" id="pkBack">Back</button><button class="btn" id="pkPut" ${fits() ? "" : "disabled"}>Put in box</button></div>`;
    bindPart(b, P, s.unit, "packIn", () => { $("#pkPut", b).disabled = !fits(); }, () => draw(b), () => $("#pkPut", b).click());
    $("#allBtn", b).onclick = () => { setPart(P, s.unit, have); draw(b); };
    $("#pkBack", b).onclick = () => { Object.assign(P, { pick: null, amt: "", W: null }); draw(b); };
    $("#pkPut", b).onclick = async () => {
      if (!fits()) return;
      busy($("#pkPut", b), "Saving…");
      const amt = partAmt(P, s.unit);
      const { error } = await sb.rpc("move_food", {
        p_from: "spot", p_from_id: sid, p_item: s.item, p_unit: s.unit,
        p_to: "box", p_to_id: fid, p_amt: amt, p_name: name, p_addr: addr,
      });
      if (error) { toast(why(error)); return draw(b); }
      toast(`${amtText(s.unit, amt)} ${s.item.toLowerCase()} → box`);
      Object.assign(P, { pick: null, amt: "", W: null });
      await reload(["boxes", "stock"]);
      if (location.hash === `#fridge-${fid}`) drawFridge(fid);
      draw(b);
    };
    $("#packIn", b).focus();
  };
  openSheet("", draw);
}


// ── drop-off ────────────────────────────────────────────────────────────────

// Maintenance at every stop. All start checked. They uncheck what wasn't done
// or was wrong, and say why in the note.

const CHECKS = [
  ["wiped", "Wiped it out"],
  ["spoiled", "Pulled anything spoiled"],
  ["door", "Door shuts and seals"],
  ["cold", "Cold and has power, if it's a fridge"],
];

const lineKey = l => `${l.item.trim().toLowerCase()}|${l.unit}`;
const goingBox = id => food.going.find(b => b.fridge_id === id);
const boxLb = lines => lines.reduce((a, l) => a + Number(l.lb), 0);

async function dropoff() {
  withMap(location.hash, () => drawDrop());
  await foodScreen(["going"], drawDrop);
}

function drawDrop(first) {
  if (trip?.step === 1 && !(goingBox(trip.fridge) && carries(goingBox(trip.fridge)))) trip = null;
  const html = !trip ? dropList() : trip.step === 0 ? dropWhere() : trip.step === 1 ? dropAt() : dropDone();
  (first ? show : paint)(html, bindDrop);
}

const goingPill = b => b.state === "out" ? `<span class="pill p-blue">${b.mine ? "You have it" : b.taken_by ? `Out with ${esc(firstName(b.taken_by))}` : "Out"}</span>` : `<span class="pill p-green">Ready</span>`;

// Drivers deliver and put back only the boxes they took. Seed's crew can do
// either for any box. The database holds the same rule.

const carries = b => b.state === "out" && (b.mine || state.me.role !== "driver");
const backBtn = b => carries(b) ? `<button class="btn alt slim fit" data-putback="${b.fridge_id}" style="margin-top:10px">Put back</button>` : "";

function boxItems(b) {
  return `${b.lines.map(l => `<div class="line"><div class="grow nm">${esc(stockText(l))}</div><span class="muted">${lbOne(l)}</span></div>`).join("")}
    <div class="row between" style="border-top:1px solid var(--line);padding-top:10px"><b>Total</b><b>${lbNote(b.lines)}</b></div>`;
}

// Boxes ready or out. With room for two columns: a table, with the picked box
// beside it. On a phone or most tablets: tap a box to open it.

const roomy = () => wide() && $("#view").clientWidth >= 890;
let wasRoomy = null;
addEventListener("resize", () => {
  if (!$("#startDrop") || roomy() === wasRoomy) return;
  drawDrop();
});

function dropList() {
  const driver = state.me.role === "driver";
  wasRoomy = roomy();
  const load = [...food.going].sort(byNeed);
  const ready = load.some(b => b.state === "ready");
  const carrying = load.some(carries);
  const pick = load.find(b => b.fridge_id === dropPick) ?? (roomy() ? load[0] : null);
  const list = !load.length ? `<div class="card empty">No boxes ready yet.</div>`
    : roomy() ? `<div class="drop-split">
      <div class="card"><table class="tbl">
        <thead><tr><th>Fridge or blessing box</th><th>On the map</th><th>Box</th><th class="num">≈ lb</th></tr></thead>
        <tbody>${load.map(b => { const f = fridgeOf(b.fridge_id); return `<tr class="hit ${b === pick ? "sel" : ""}" data-drop="${b.fridge_id}">
          <td><b>${esc(b.name)}</b><div class="small muted">${esc(b.addr ?? "")}</div></td>
          <td>${f ? `<span class="pill ${MAPPILL[f.map][1]}">${MAPPILL[f.map][0]}</span><div class="small muted">${agoText(f.at)}</div>` : ""}</td>
          <td>${goingPill(b)}</td><td class="num">${lbNote(b.lines)}</td></tr>`; }).join("")}</tbody>
      </table></div>
      <div class="card">
        <div class="row between"><div class="grow"><b class="formhead">${esc(pick.name)}</b><div class="small muted">${esc(pick.addr ?? "")}</div>
          <div class="small muted">${mapLine(fridgeOf(pick.fridge_id))}</div></div>${goingPill(pick)}</div>
        <h2>What's going</h2>
        ${boxItems(pick)}${backBtn(pick)}
      </div></div>`
    : load.map(b => `<div class="card hit" data-drop="${b.fridge_id}">
      <div class="row between"><div class="grow"><b>${esc(b.name)}</b><div class="small muted">${esc(b.addr ?? "")} · ${lbNote(b.lines)}</div></div>
        ${goingPill(b)}<span class="chev">${b === pick ? "⌄" : "›"}</span></div>
      ${b === pick ? `<div style="margin-top:6px"><div class="small muted" style="margin-bottom:4px">${mapLine(fridgeOf(b.fridge_id))}</div>${boxItems(b)}</div>` : ""}
      ${backBtn(b)}
    </div>`).join("");
  return `<h1>${driver ? `Hi, ${esc(firstName(state.me.name))}` : "Drop-off"}</h1>
    <p class="sub">${driver && state.me.org ? `${esc(state.me.org)} · ` : ""}Take boxes out to fridges and blessing boxes. Open a box to see what's in it.</p>
    <div class="btns acts" style="margin-bottom:6px;max-width:720px">
      ${ready ? `<button class="btn alt" id="takeBoxes">Take boxes</button>` : ""}
      <button class="btn" id="startDrop" ${carrying ? "" : "disabled"} ${ready ? "" : 'style="grid-column:span 2"'}>I'm at the fridge or blessing box</button>
    </div>
    <h2>Boxes going out</h2>
    ${list}`;
}

const stepBar = () => `<div class="steps">${[0, 1, 2].map(i => `<span class="${i <= trip.step ? "on" : ""}"></span>`).join("")}</div>`;

// Scanning the map sticker comes with camera scanning. For now they pick the
// stop from the boxes they're carrying.

function dropWhere() {
  const out = food.going.filter(carries).sort((a, b) => b.mine - a.mine || byNeed(a, b));
  return `${stepBar()}<h1>Where are you?</h1>
    <p class="sub">Pick the fridge or blessing box you're at.</p>
    <div class="card narrow" style="padding:0 14px">${out.map(b => `
      <div class="line hit" data-at="${b.fridge_id}"><div class="grow"><div class="nm">${esc(b.name)}</div><div class="small muted">${esc(b.addr ?? "")}</div></div>
      ${b.mine ? "" : goingPill(b)}<span class="chev">›</span></div>`).join("")}</div>
    <div class="acts" style="margin-top:12px"><button class="btn alt" id="cancelDrop">Back</button></div>`;
}

function dropAt() {
  const b = goingBox(trip.fridge);
  const kept = b.lines.filter(l => !trip.skip.has(lineKey(l)));
  return `${stepBar()}<h1>${esc(b.name)}</h1>
    <p class="sub">${esc(b.addr ?? "")}</p>
    <div class="drop-step"><div>
      <div class="card">
        <div class="row between"><b>What went in</b><span class="small muted">Uncheck anything that didn't</span></div>
        ${b.lines.map(l => `<label class="line" style="cursor:pointer">
          <input type="checkbox" class="tick" data-skip="${esc(lineKey(l))}" ${trip.skip.has(lineKey(l)) ? "" : "checked"}>
          <div class="grow nm">${esc(stockText(l))}</div><span class="small muted">${lbOne(l)}</span></label>`).join("")}
        <div class="row between" style="border-top:1px solid var(--line);padding-top:10px"><b>Total</b><b>${lbNote(kept)}</b></div>
        ${trip.skip.size ? `<p class="small muted" style="margin:8px 0 0">Unchecked food stays in the box and comes back to Seed.</p>` : ""}
      </div>
      <div class="card">
        <div class="row between"><b>While you're there</b><span class="small muted">Uncheck what wasn't done</span></div>
        ${CHECKS.map(([k, t]) => `<label class="line" style="cursor:pointer">
          <input type="checkbox" class="tick" data-check="${k}" ${trip.checks[k] ? "checked" : ""}><div class="grow">${t}</div></label>`).join("")}
        <label class="f" for="dNote">Anything wrong? <span class="muted">(optional)</span></label>
        <input class="t" id="dNote" maxlength="500" autocomplete="off" value="${esc(trip.note)}" placeholder="e.g. door seal is torn">
      </div>
    </div><div>
      <label class="f" style="margin-top:0">Photo of the inside</label>
      <label class="photo ${trip.url ? "has" : ""}" style="${trip.url ? `background-image:url(${trip.url})` : ""}">
        <span>📷 Tap to take a photo</span>
        <input type="file" accept="image/*" capture="environment" id="photoIn" hidden>
      </label>
      <label class="f">How full is it now?</label>
      <div class="seg" id="stSeg">${["stocked", "low", "empty"].map(k => `<button data-v="${k}" class="${trip.status === k ? "on" : ""}">${MAPPILL[k][0]}</button>`).join("")}</div>
      <div style="margin-top:16px"><button class="btn" id="closeDrop" ${trip.photo ? "" : "disabled"}>Close out drop</button></div>
      ${trip.photo ? "" : `<p class="small muted" style="text-align:center;margin:6px">A photo is required to close.</p>`}
      <button class="btn alt" id="cancelDrop" style="margin-top:10px">Back</button>
    </div></div>`;
}

// What the map would show, for when posting turns on. Nothing is sent now.

function dropDone() {
  const kinds = [...new Set(trip.kept.map(l => kindText(l).toLowerCase()))].join(", ");
  const body = `Seed Theater drop · ${trip.lb ? `${fmt0(trip.lb)} lb` : `${trip.kept.length} item${trip.kept.length === 1 ? "" : "s"}`}${kinds ? `: ${kinds}` : ""}`;
  const pin = { stocked: "var(--green)", low: "var(--gold)", empty: "var(--clay)" }[trip.status];
  const more = food.going.some(carries);
  return `${stepBar()}<h1>Drop closed ✓</h1>
    <p class="sub">${esc(trip.name)} · ${lbNote(trip.kept)} · saved in Seed's app</p>
    <div class="drop-step"><div>
      <div class="note">Not sent to the fridge map. Posting to the map is off for now.</div>
      <h2>If posting were on, the map would show</h2>
      <div class="card">
        <div class="maprow"><div class="pin" style="background:${pin}"></div>
          <div class="grow"><b>${esc(trip.name)}</b><div class="small"><span class="pill ${MAPPILL[trip.status][1]}">${MAPPILL[trip.status][0]}</span> · just now</div>
          <div class="small" style="margin-top:6px">${esc(body)}</div></div></div>
        <div class="photo has" style="height:120px;margin-top:10px;background-image:url(${trip.url})"></div>
      </div>
    </div><div>
      <button class="btn" id="nextStop">${more ? "Next stop" : "Done"}</button>
    </div></div>`;
}

function bindDrop(v) {
  v.querySelectorAll("[data-drop]").forEach(x => x.onclick = () => {
    dropPick = roomy() || dropPick !== x.dataset.drop ? x.dataset.drop : null;
    drawDrop();
  });
  $("#takeBoxes", v)?.addEventListener("click", takeSheet);
  v.querySelectorAll("[data-putback]").forEach(x => x.onclick = e => { e.stopPropagation(); putBackSheet(goingBox(x.dataset.putback)); });
  $("#startDrop", v)?.addEventListener("click", startTrip);
  $("#cancelDrop", v)?.addEventListener("click", () => { if (trip?.url) URL.revokeObjectURL(trip.url); trip = null; drawDrop(true); });
  v.querySelectorAll("[data-at]").forEach(x => x.onclick = () => { Object.assign(trip, { step: 1, fridge: x.dataset.at }); drawDrop(true); });
  v.querySelectorAll("[data-skip]").forEach(x => x.onchange = () => {
    if (x.checked) trip.skip.delete(x.dataset.skip); else trip.skip.add(x.dataset.skip);
    drawDrop();
  });
  v.querySelectorAll("[data-check]").forEach(x => x.onchange = () => { trip.checks[x.dataset.check] = x.checked; });
  const note = $("#dNote", v);
  if (note) note.oninput = () => { trip.note = note.value; };
  $("#photoIn", v)?.addEventListener("change", async e => {
    const file = e.target.files[0];
    if (!file) return;
    const blob = await shrink(file);
    if (trip.url) URL.revokeObjectURL(trip.url);
    Object.assign(trip, { photo: blob, url: URL.createObjectURL(blob), path: null });
    drawDrop();
  });
  v.querySelectorAll("#stSeg button").forEach(x => x.onclick = () => { trip.status = x.dataset.v; drawDrop(); });
  $("#closeDrop", v)?.addEventListener("click", e => closeDrop(e.target));
  $("#nextStop", v)?.addEventListener("click", () => {
    if (trip.url) URL.revokeObjectURL(trip.url);
    trip = null;
    if (food.going.some(carries)) startTrip();
    else drawDrop(true);
  });
}

// A stop starts at "Where are you?", or skips it when there's one box out.

function startTrip() {
  const out = food.going.filter(carries);
  trip = { step: 0, skip: new Set(), checks: Object.fromEntries(CHECKS.map(([k]) => [k, true])), status: "stocked", note: "" };
  if (out.length === 1) Object.assign(trip, { step: 1, fridge: out[0].fridge_id });
  drawDrop(true);
}

// Phone photos run several megabytes. A smaller copy uploads fast on one bar
// of signal at the fridge and still shows what's inside. A phone too slow to
// shrink it in 5 seconds sends the photo as it is.

async function shrink(file, max = 1600) {
  const work = (async () => {
    const img = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    img.close?.();
    return (await new Promise(r => c.toBlob(r, "image/jpeg", 0.8))) ?? file;
  })();
  const slow = new Promise(r => setTimeout(() => r(file), 5000));
  return Promise.race([work, slow]).catch(() => file);
}

// The photo goes to Seed's private drops folder first, then the drop closes.
// If closing fails, the photo stays uploaded and the retry skips it.

async function closeDrop(btn) {
  busy(btn, "Saving…");
  const b = goingBox(trip.fridge);
  try {
    if (!trip.path) {
      const jpeg = trip.photo.type === "image/jpeg";
      const path = `${trip.fridge}/${Date.now()}.${jpeg ? "jpg" : (trip.photo.type.split("/")[1] || "img")}`;
      const { error } = await sb.storage.from("drops").upload(path, trip.photo, { contentType: trip.photo.type || "image/jpeg", upsert: false });
      if (error) throw error;
      trip.path = path;
    }
    const skip = b.lines.filter(l => trip.skip.has(lineKey(l))).map(l => ({ item: l.item, unit: l.unit }));
    const { error } = await sb.rpc("close_drop", {
      p_fridge: trip.fridge, p_status: trip.status, p_photo: trip.path,
      p_skip: skip, p_checks: trip.checks, p_note: trip.note.trim() || null,
    });
    if (error) throw error;
    const kept = b.lines.filter(l => !trip.skip.has(lineKey(l)));
    Object.assign(trip, { step: 2, name: b.name, kept, lb: boxLb(kept) });
    await reload(["going"]);
    drawDrop(true);
  } catch (e) {
    unbusy(btn, "Close out drop");
    toast(why(e));
  }
}

// Undoes taking a box, by mistake or because it couldn't be delivered.

function putBackSheet(b) {
  openSheet(`<h1>Put ${esc(b.name)}'s box back?</h1>
    <p class="sub">Only if the box is at Seed. It goes back to Ready with the same food in it.</p>
    <div class="btns"><button class="btn alt" id="pbNo">Cancel</button><button class="btn" id="pbYes">Put it back</button></div>`, s => {
    $("#pbNo", s).onclick = closeSheet;
    $("#pbYes", s).onclick = async e => {
      busy(e.target, "Saving…");
      const { error } = await sb.rpc("set_box", { p_fridge: b.fridge_id, p_state: "ready" });
      if (error) { unbusy(e.target, "Put it back"); return toast(why(error)); }
      closeSheet();
      toast(`${b.name} is back to Ready`);
      await reload(["going"]);
      if (location.hash === "#dropoff" || state.me.role === "driver") drawDrop();
    };
  });
}

// Ready boxes, taken one at a time as they go in the car.

function takeSheet() {
  const draw = b => {
    const list = food.going.filter(x => x.state === "ready" || x.mine || x.taken);
    b.innerHTML = `<h1>Take boxes</h1>
      <p class="sub">Tap each box as it goes in the car.</p>
      <div class="card" style="padding:4px 14px">${list.map(x => `
        <div class="line"><div class="grow"><div class="nm">${esc(x.name)}</div><div class="small muted">${lbNote(x.lines)}</div></div>
        ${x.state === "out"
          ? `<span class="pill p-blue">Taken</span><button class="btn alt slim fit" data-back="${x.fridge_id}">Put back</button>`
          : `<button class="btn slim fit" data-take="${x.fridge_id}">Take it</button>`}</div>`).join("") || `<div class="empty">No boxes are ready.</div>`}</div>
      <div style="margin-top:14px"><button class="btn" id="takeDone">Done</button></div>`;
    const set = async (id, to) => {
      const { error } = await sb.rpc("set_box", { p_fridge: id, p_state: to });
      if (error) return toast(why(error));
      const x = goingBox(id);
      Object.assign(x, { state: to, taken: true, mine: to === "out", taken_by: to === "out" ? state.me.name : null });
      draw(b);
    };
    b.querySelectorAll("[data-take]").forEach(y => y.onclick = () => set(y.dataset.take, "out"));
    b.querySelectorAll("[data-back]").forEach(y => y.onclick = () => set(y.dataset.back, "ready"));
    $("#takeDone", b).onclick = async () => {
      closeSheet();
      await reload(["going"]);
      drawDrop();
    };
  };
  openSheet("", draw);
}
