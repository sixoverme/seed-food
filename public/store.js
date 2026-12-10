// Store. Seed's own shelves, fridges, racks, and bins. Counts are estimates,
// because clients don't always get scanned out. A recount sets them right, and
// a lower count means clients took it.
//
// Loads after fridges.js and before app.js, and uses the earlier files.


// ── shared ──────────────────────────────────────────────────────────────────

const LOW = 5;
const lowDot = s => s.unit !== "lb" && Number(s.amt) <= LOW ? `<span class="lowdot" title="running low"></span>` : "";
const spotById = id => food.spots.find(s => s.id === id);
const spotKinds = sp => sp.kinds?.length ? sp.kinds.map(k => KIND[k]?.label ?? k).join(", ") : "any kind";

function countedText(sp) {
  if (!sp.counted_at) return "not counted yet";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(sp.counted_at));
  const back = (Date.parse(todayIso()) - Date.parse(day)) / 864e5;
  return back === 0 ? "counted today" : back === 1 ? "counted yesterday" : `counted ${fmtDate(day)}`;
}


// ── the store ───────────────────────────────────────────────────────────────

async function storePage() {
  await foodScreen(["spots", "stock"], drawStore);
}

function drawStore(first) {
  const live = food.spots.filter(sp => !sp.removed_at);
  (first ? show : paint)(`<h1>Our store</h1>
    <p class="sub">Counts are estimates, since clients don't always get scanned out. Open a spot to count it or move food.
      <span class="lowdot"></span>means ${LOW} or fewer left.</p>
    <div class="btns acts">
      <button class="btn" id="pickup">Client pickup</button>
      <button class="btn alt" id="addSpot">＋ Add a spot</button>
    </div>
    <h2>Spots</h2>
    <div class="grid">${live.map(sp => {
      const rows = stockAt("spot", sp.id);
      return `<a class="card hit" href="#spot-${sp.id}">
        <div class="row between"><div class="grow"><b>${esc(sp.name)}</b><div class="small muted">${countedText(sp)}</div></div><span class="chev">›</span></div>
        <div style="margin-top:6px">${rows.length ? rows.map(s => `<div class="row between small" style="padding:3px 0">
          <span>${lowDot(s)}${esc(s.item)}</span><b class="${lowDot(s) ? "" : "muted"}">${amtText(s.unit, Number(s.amt))}</b></div>`).join("")
          : `<div class="small muted">Empty.</div>`}</div></a>`;
    }).join("") || `<div class="card empty">No spots yet. Add the store's shelves, fridges, and bins.</div>`}</div>`, v => {
    $("#pickup", v).onclick = pickupSheet;
    $("#addSpot", v).onclick = () => spotSheet(null);
  });
}


// ── one spot ────────────────────────────────────────────────────────────────

// Type what's really there and save, or move part of an item somewhere else.

async function spotPage() {
  const id = location.hash.slice("#spot-".length);
  await foodScreen(["spots", "stock", "boxes"], first => drawSpot(id, first));
}

function drawSpot(id, first) {
  const sp = spotById(id);
  const draw = first ? show : paint;
  if (!sp || sp.removed_at) {
    return draw(`<a href="#store" class="back">‹ Store</a><h1>Spot not found</h1><p class="sub">It may have been removed.</p>`);
  }
  const rows = stockAt("spot", id);
  draw(`<a href="#store" class="back">‹ Store</a>
    <h1>${esc(sp.name)}</h1>
    <p class="sub">${esc(spotKinds(sp))} · ${countedText(sp)} · <a href="#" id="editSpot">Edit</a></p>
    <div class="card narrow">${rows.length ? rows.map((s, i) => `
      <div class="line">${kindDot(s)}<div class="grow"><div class="nm">${lowDot(s)}${esc(s.item)}</div><div class="small muted">≈${fmt(s.lb)} lb</div></div>
        <input class="t qin" data-i="${i}" inputmode="decimal" value="${esc(typed[typedKey(id, s)] ?? String(round3(Number(s.amt))))}" aria-label="How many ${esc(s.item)}">
        <span class="small muted unit">${s.unit === "each" ? "" : esc(unitWord(s.unit, 2))}</span>
        <button class="btn alt slim fit" data-move="${i}">Move</button></div>`).join("")
      : `<div class="empty">Nothing here.</div>`}</div>
    <div class="acts" style="margin-top:8px"><button class="btn" id="saveCount">Save count</button></div>
    <p class="small muted narrow" style="margin:8px 2px">${rows.length
      ? "Type what's really there. A lower count means clients took it. Food that went bad goes to compost with Move."
      : "Saving an empty count still marks the spot as checked."}</p>`, v => {
    $("#editSpot", v).onclick = e => { e.preventDefault(); spotSheet(sp); };
    v.querySelectorAll("[data-i]").forEach(x => x.oninput = () => { typed[typedKey(id, rows[+x.dataset.i])] = x.value; });
    v.querySelectorAll("[data-move]").forEach(x => x.onclick = () =>
      moveSheet({ kind: "spot", id }, rows[+x.dataset.move], () => { if (location.hash === `#spot-${id}`) drawSpot(id); }));

    // Saving with nothing changed still counts as checking the spot.

    $("#saveCount", v).onclick = async e => {
      const counts = [];
      for (const s of rows) {
        const t = typed[typedKey(id, s)];
        if (t === undefined) continue;
        const amt = Number(t.trim());
        if (t.trim() === "" || !(amt >= 0)) return toast(`Type a number for ${s.item}.`);
        if (amt !== round3(Number(s.amt))) counts.push({ item: s.item, unit: s.unit, amt });
      }
      busy(e.target, "Saving…");
      const { error } = await sb.rpc("save_count", { p_place: "spot", p_id: id, p_counts: counts });
      if (error) { unbusy(e.target, "Save count"); return toast(why(error)); }
      rows.forEach(s => delete typed[typedKey(id, s)]);
      toast(counts.length ? "Count saved" : "Checked. Nothing changed.");
      await reload(["spots", "stock"]);
      if (location.hash === `#spot-${id}`) drawSpot(id);
    };
  });
}

// Add a spot, or rename one and set the kinds of food that go there. Sorting
// suggests a spot by kind. Only an empty spot can be removed.

function spotSheet(sp) {
  const P = { name: sp?.name ?? "", kinds: [...(sp?.kinds ?? [])] };
  const empty = sp && !stockAt("spot", sp.id).length;
  const draw = b => {
    b.innerHTML = `<h1>${sp ? "Edit spot" : "Add a spot"}</h1>
      <p class="sub">A shelf, fridge, rack, or bin in the store.</p>
      <label class="f" for="spName">Name</label>
      <input class="t" id="spName" maxlength="60" placeholder="Store fridge 3, canned goods shelf…" autocomplete="off" value="${esc(P.name)}">
      <label class="f">What kinds of food go here?</label>
      <div class="chips" id="spKinds">${Object.keys(KIND).filter(k => k !== "other").map(k =>
        `<button data-v="${k}" class="${P.kinds.includes(k) ? "on" : ""}">${KIND[k].label}</button>`).join("")}</div>
      <p class="small muted" style="margin:6px 2px 0">Sorting suggests this spot for these kinds. Leave them all off for a mixed spot.</p>
      <div style="margin-top:14px"><button class="btn" id="spSave" ${P.name.trim() ? "" : "disabled"}>${sp ? "Save" : "Add spot"}</button></div>
      ${sp ? `<div style="margin-top:8px"><button class="btn alt" id="spDel" ${empty ? "" : "disabled"}>Remove spot</button></div>
        ${empty ? "" : `<p class="small muted" style="margin:6px 2px 0">Move everything out before you remove it.</p>`}` : ""}`;
    const nm = $("#spName", b);
    nm.oninput = () => { P.name = nm.value; $("#spSave", b).disabled = !P.name.trim(); };
    b.querySelectorAll("#spKinds button").forEach(y => y.onclick = () => {
      const k = y.dataset.v;
      P.kinds = P.kinds.includes(k) ? P.kinds.filter(x => x !== k) : [...P.kinds, k];
      y.classList.toggle("on");
    });
    $("#spSave", b).onclick = async () => {
      const name = P.name.trim();
      if (!name) return;
      busy($("#spSave", b), "Saving…");
      const res = sp
        ? await sb.from("spots").update({ name, kinds: P.kinds }).eq("id", sp.id)
        : await sb.from("spots").insert({ name, kinds: P.kinds }).select().single();
      if (res.error) { unbusy($("#spSave", b), sp ? "Save" : "Add spot"); return toast(why(res.error)); }
      closeSheet();
      await reload(["spots"]);
      if (sp) {
        toast("Spot saved");
        if (location.hash === `#spot-${sp.id}`) drawSpot(sp.id);
      } else {
        toast("Spot added");
        location.hash = `#spot-${res.data.id}`;
      }
    };
    $("#spDel", b)?.addEventListener("click", async () => {
      const { error } = await sb.from("spots").update({ removed_at: new Date().toISOString() }).eq("id", sp.id);
      if (error) return toast(why(error));
      closeSheet();
      toast("Spot removed");
      location.hash = "#store";
    });
    if (!sp) nm.focus();
  };
  openSheet("", draw);
}


// ── client pickup ───────────────────────────────────────────────────────────

// Scan what a client takes. A Bluetooth or USB scanner types into the box.
// Food logged without a barcode can't be scanned out, so the next count
// catches it.

function pickupSheet() {
  const taken = [];
  const draw = (b, msg = "") => {
    b.innerHTML = `<h1>Client pickup</h1>
      <p class="sub">Scan what they take. Skip it if the line's long. The counts catch up the next time someone counts the spot.</p>
      <label class="f" for="outIn">Barcode</label>
      <input class="t" id="outIn" inputmode="numeric" placeholder="scan, or type the numbers and press Enter" autocomplete="off">
      <p class="${msg ? "err" : "small muted"}" style="margin:6px 2px 10px">${msg ? esc(msg) : "A Bluetooth or USB scanner types here."}</p>
      <div class="card" style="padding:4px 14px">${taken.length ? taken.map(t => `<div class="line"><div class="grow nm">${esc(t.item)}</div><span class="small muted">${esc(t.from)}</span></div>`).join("")
        : `<div class="empty">Nothing scanned yet.</div>`}</div>
      <button class="btn" id="doneOut" style="margin-top:8px">Done · ${taken.length} item${taken.length === 1 ? "" : "s"}</button>`;
    const inp = $("#outIn", b);
    inp.onkeydown = async e => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const upc = inp.value.replace(/\D/g, "");
      if (!/^\d{8,14}$/.test(upc)) return draw(b, "That barcode doesn't look right. Scan it again.");
      const p = await product(upc);
      if (p === undefined) return draw(b, "Can't reach Seed. Check your signal.");
      if (!p) return draw(b, "Seed hasn't logged that barcode. The next count catches it.");
      const where = food.stock
        .filter(s => s.place === "spot" && s.key === p.item.trim().toLowerCase() && s.unit === p.unit && Number(s.amt) >= 1)
        .sort((a, c) => Number(c.amt) - Number(a.amt))[0];
      if (!where) return draw(b, `No ${p.item} on any shelf count. The next count catches it.`);
      const { error } = await sb.rpc("scan_out", { p_spot: where.place_id, p_item: where.item, p_unit: where.unit, p_amt: 1 });
      if (error) return draw(b, why(error));
      taken.unshift({ item: where.item, from: spotById(where.place_id)?.name ?? "" });
      await reload(["stock"]);
      draw(b);
    };
    $("#doneOut", b).onclick = () => {
      closeSheet();
      if (taken.length) toast(`${taken.length} item${taken.length === 1 ? "" : "s"} out`);
      if (location.hash === "#store") drawStore();
    };
    inp.focus();
  };
  openSheet("", b => draw(b));
}
