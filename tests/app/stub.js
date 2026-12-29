// Stands in for supabase-js in the browser tests and the demo. Tables are
// plain arrays in window.FAKE and every call lands in FAKE.calls. The food
// functions check the same things the database does and fail with the same
// words. Row rules are not modelled here beyond "a turned-off person reads
// nothing" and "drivers read no food"; tests/sql covers them.
//
// FAKE.fakeWeb answers the fridge map and Open Food Facts with fake data.
// demo.sh turns it off to read the real map.

(() => {
  const ADMIN = "aaaaaaaa-0000-0000-0000-000000000001";
  const VOL = "aaaaaaaa-0000-0000-0000-000000000002";
  const DRIVER = "aaaaaaaa-0000-0000-0000-000000000004";
  const soon = new Date(Date.now() + 5 * 864e5).toISOString();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const daysAgo = n => { const d = new Date(today + "T12:00"); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  const hoursAgo = n => new Date(Date.now() - n * 3600e3).toISOString();
  const listeners = [];
  const uid = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, "0")}`;

  // Donors: one with an org, one bakery, one written only as "Mark", one archived.

  const D = { north: uid("d0000001", 1), hill: uid("d0000002", 2), mark: uid("d0000003", 3), church: uid("d0000004", 4) };
  const S = { f1: uid("50000001", 1), f2: uid("50000002", 2), bread: uid("50000003", 3), dry: uid("50000004", 4), hyg: uid("50000005", 5) };
  const M = { north: uid("f0000001", 1), east: uid("f0000002", 2), glass: uid("f0000003", 3), river: uid("f0000004", 4), old: uid("f0000005", 5) };

  const F = window.FAKE = {
    ADMIN, VOL, DRIVER, D, S, M,
    NEW: "1".repeat(64), RELINK: "2".repeat(64), USED: "3".repeat(64),
    session: null,
    offline: false,
    fakeWeb: true,
    claim: null,
    rpcError: null,
    updateError: null,
    insertError: null,
    clipboard: null,
    calls: [],
    users: [
      { id: ADMIN, email: "eliz@example.com", password: "adminpass" },
      { id: VOL, email: "ann@example.com", password: "annpass12" },
      { id: DRIVER, email: "andre@example.com", password: "drivepass" },
    ],
    people: [
      { id: ADMIN, name: "Elizabeth Ward", email: "eliz@example.com", role: "admin", active: true },
      { id: VOL, name: "Ann Bell", email: "ann@example.com", role: "volunteer", active: true },
      { id: "aaaaaaaa-0000-0000-0000-000000000003", name: '<img src=x onerror="window.PWNED=1">', email: "x@example.com", role: "volunteer", active: true },
      { id: DRIVER, name: "Andre Cole", email: "andre@example.com", role: "driver", org: "Partner org", active: true },
    ],
    invites: [
      { code: "b".repeat(64), label: "Bo", role: "volunteer", person_id: null, claimed_at: null, expires_at: soon, created_at: new Date().toISOString() },
    ],
    infos: {},
    signedOutElsewhere() { F.session = null; listeners.forEach(l => l("SIGNED_OUT", null)); },

    donors: [
      { id: D.north, org: "Northside Market", kind: "Grocery store", address: "store #12, Dayton Blvd", contact: "Rita Long", reach: null, aka: [], archived_at: null },
      { id: D.hill, org: "Hill City Bakery", kind: "Bakery", address: null, contact: null, reach: null, aka: [], archived_at: null },
      { id: D.mark, org: null, kind: null, address: null, contact: "Mark", reach: null, aka: ["Mark"], archived_at: null },
      { id: D.church, org: "Eastgate Church", kind: "Church or group", address: null, contact: null, reach: null, aka: [], archived_at: daysAgo(40) },
    ],
    intakes: [
      { id: "i0", on_date: daysAgo(45), donor_id: D.church, created_at: hoursAgo(1080) },
      { id: "i1", on_date: daysAgo(20), donor_id: D.north, created_at: hoursAgo(480) },
      { id: "i2", on_date: daysAgo(16), donor_id: D.hill, created_at: hoursAgo(384) },
      { id: "i3", on_date: daysAgo(9), donor_id: D.north, created_at: hoursAgo(216) },
      { id: "i4", on_date: daysAgo(2), donor_id: D.mark, created_at: hoursAgo(48) },
    ],

    // Older lines came from the spreadsheet. The last intake is half sorted.

    lines: [
      { id: 11, intake_id: "i3", item: "Takis", kind: "grocery", other_kind: null, how: "sheet", qty: 10, unit: "pkg", lb_per: 0.62, upc: null },
      { id: 10, intake_id: "i0", item: "Canned beans", kind: "grocery", other_kind: null, how: "sheet", qty: 4, unit: "case", lb_per: 25, upc: null },
      { id: 1, intake_id: "i1", item: "Cabbage", kind: "produce", other_kind: null, how: "sheet", qty: 56, unit: "head", lb_per: 2.5, upc: null },
      { id: 2, intake_id: "i1", item: "Salad mix", kind: "produce", other_kind: null, how: "sheet", qty: 6, unit: "cbag", lb_per: 5, upc: null },
      { id: 3, intake_id: "i1", item: "Hummus", kind: "refrig", other_kind: null, how: "sheet", qty: 30, unit: "pkg", lb_per: 0.75, upc: null },
      { id: 4, intake_id: "i2", item: "Bagels", kind: "bakery", other_kind: null, how: "sheet", qty: 23, unit: "pkg", lb_per: 1.25, upc: null },
      { id: 5, intake_id: "i2", item: "Sourdough loaves", kind: "bakery", other_kind: null, how: "sheet", qty: 10, unit: "loaf", lb_per: 1.25, upc: null },
      { id: 6, intake_id: "i3", item: "Cabbage", kind: "produce", other_kind: null, how: "sheet", qty: 20, unit: "head", lb_per: 2.5, upc: null },
      { id: 7, intake_id: "i3", item: "Yogurt", kind: "refrig", other_kind: null, how: "sheet", qty: 9, unit: "pkg", lb_per: 0.5, upc: null },
      { id: 8, intake_id: "i4", item: "Apples", kind: "produce", other_kind: null, how: "weigh", qty: 38, unit: "lb", lb_per: 1, upc: null },
      { id: 9, intake_id: "i4", item: "Watermelon", kind: "produce", other_kind: null, how: "count", qty: 5, unit: "each", lb_per: 18, upc: null },
    ],
    products: [
      { upc: "0757528007544", item: "Takis", kind: "grocery", other_kind: null, unit: "pkg", lb_per: 0.62, found: "Takis Fuego, 9.9 oz" },
      { upc: "0012000001291", item: "Aquafina", kind: "grocery", other_kind: null, unit: "case", lb_per: 26, found: "Aquafina water, 24 x 16.9 oz" },
    ],
    spots: [
      { id: S.f1, name: "Store fridge 1", kinds: ["refrig", "meat", "frozen"], counted_at: hoursAgo(26), removed_at: null },
      { id: S.f2, name: "Store fridge 2", kinds: ["produce"], counted_at: hoursAgo(26), removed_at: null },
      { id: S.bread, name: "Bread rack", kinds: ["bakery"], counted_at: hoursAgo(96), removed_at: null },
      { id: S.dry, name: "Dry goods shelf", kinds: ["grocery"], counted_at: null, removed_at: null },
      { id: S.hyg, name: "Hygiene shelf", kinds: ["nonfood"], counted_at: null, removed_at: null },
    ],
    boxes: [
      { fridge_id: M.east, name: "Eastlake Fridge", addr: "2 East St", state: "packing", changed_at: hoursAgo(430) },
      { fridge_id: M.river, name: "Riverside Fridge", addr: "100 River St", state: "out", taken_by: DRIVER, changed_at: hoursAgo(1) },
      { fridge_id: M.north, name: "Northside Fridge", addr: "1 North Ave", state: "ready", changed_at: hoursAgo(20) },
      { fridge_id: M.glass, name: "Glass St Pantry Box", addr: "3 Glass St", state: "packing", changed_at: hoursAgo(30) },
    ],

    // The ledger, filled in below from the lines: what's on the shelves, in
    // the boxes, and in the compost bin.

    events: [],
    pickups: [
      { id: uid("c0000001", 1), on_date: daysAgo(7), at: hoursAgo(168), lb: 22, who: "Green Loop Compost", by: ADMIN },
    ],
    drops: [],
    uploads: [],

    // Households served, from the booking page. Counts only.

    visits: [
      { on_date: daysAgo(2), booked: 6, done: 5 },
      { on_date: daysAgo(1), booked: 4, done: 4 },
    ],

    // The fridge map's public tables.

    map: {
      fridges: [
        { id: M.north, name: "Northside Fridge", address: "1 North Ave", decay_hours: 48 },
        { id: M.east, name: "Eastlake Fridge", address: "2 East St", decay_hours: 48 },
        { id: M.glass, name: "Glass St Pantry Box", address: "3 Glass St", decay_hours: 48 },
        { id: M.river, name: "Riverside Fridge", address: "100 River St", decay_hours: 48 },
        { id: M.old, name: "Old Town Fridge", address: "5 Old Rd", decay_hours: 48 },
      ],
      reports: [
        { fridge_id: M.north, status: "stocked", created_at: hoursAgo(3) },
        { fridge_id: M.east, status: "empty", created_at: hoursAgo(2) },
        { fridge_id: M.glass, status: "low", created_at: hoursAgo(5) },
        { fridge_id: M.old, status: "empty", created_at: hoursAgo(200) },
      ],
    },

    // Open Food Facts knows one barcode Seed hasn't logged.

    off: {
      "0041220576463": { product_name: "Creamy peanut butter", brands: "Store Brand", quantity: "16 oz", product_quantity: 454, product_quantity_unit: "g" },
    },
  };
  F.infos[F.NEW] = { kind: "new", role: "volunteer", name: null, email: null };

  const PLACES = ["spot", "box", "compost"];
  const nextId = rows => Math.max(0, ...rows.map(r => r.id)) + 1;
  const round3 = n => Math.round(n * 1000) / 1000;

  function ev(e) {
    const row = {
      id: nextId(F.events), on_date: today, at: new Date().toISOString(), by: F.session?.user.id ?? ADMIN,
      other_kind: null, from_id: null, to_id: null, how: null, line_id: null, drop_id: null, pickup_id: null, ...e,
    };
    F.events.push(row);
    return row.id;
  }

  // The starting stock is dated the day each intake came in.

  let seeding = true;

  function fromLine(lineId, amt, to_kind, to_id = null) {
    const l = F.lines.find(x => x.id === lineId);
    const on = seeding ? F.intakes.find(i => i.id === l.intake_id).on_date : today;
    return ev({ item: l.item, kind: l.kind, other_kind: l.other_kind, unit: l.unit, lb_per: l.lb_per, amt,
      from_kind: "line", from_id: String(lineId), to_kind, to_id: to_kind === "compost" ? null : to_id, line_id: lineId,
      ...(seeding ? { on_date: on, at: `${on}T15:00:00Z` } : {}) });
  }

  fromLine(8, 15, "spot", S.f2);
  fromLine(6, 14, "spot", S.f2);
  fromLine(6, 6, "box", M.north);
  fromLine(3, 10, "spot", S.f1);
  fromLine(3, 6, "box", M.river);
  fromLine(7, 9, "spot", S.f1);
  fromLine(4, 12, "spot", S.bread);
  fromLine(4, 8, "box", M.river);
  fromLine(4, 3, "compost");
  fromLine(5, 6, "spot", S.bread);
  fromLine(5, 4, "box", M.north);
  fromLine(2, 2, "box", M.glass);
  fromLine(2, 1, "compost");
  fromLine(10, 4, "spot", S.dry);
  fromLine(11, 10, "spot", S.dry);

  // One drop-off from before: a driver took 8 packs of hummus to Eastlake.

  const pastDrop = uid("e0000001", 1);
  fromLine(3, 8, "box", M.east);
  ev({ item: "Hummus", kind: "refrig", unit: "pkg", lb_per: 0.75, amt: 8, from_kind: "box", from_id: M.east, to_kind: "fridge", to_id: M.east,
    drop_id: pastDrop, on_date: daysAgo(18), at: hoursAgo(18 * 24), by: DRIVER });
  F.drops.push({ id: pastDrop, fridge_id: M.east, fridge_name: "Eastlake Fridge", fridge_addr: "2 East St", on_date: daysAgo(18), at: hoursAgo(18 * 24),
    by: DRIVER, org: "Partner org", status: "stocked", photo: `${M.east}/before.jpg`, checks: {}, note: null, lb: 6, map_posted_at: null, map_error: null });
  seeding = false;

  // What's in each spot, box, and the bin: what went in minus what came out.

  function stock() {
    const m = new Map();
    const add = (place, id, e, sign) => {
      const key = e.item.trim().toLowerCase();
      const k = `${place}|${id ?? ""}|${key}|${e.unit}`;
      const r = m.get(k) ?? { place, place_id: id ?? null, key, unit: e.unit, amt: 0, lb: 0, inAmt: 0, inLb: 0 };
      r.amt += sign * e.amt;
      if (!e.lb_per) r.bare = true;
      else {
        r.lb += sign * e.amt * e.lb_per;
        if (sign > 0) { r.inAmt += e.amt; r.inLb += e.amt * e.lb_per; }
      }
      Object.assign(r, { item: e.item, kind: e.kind, other_kind: e.other_kind });
      m.set(k, r);
    };
    for (const e of F.events) {
      if (PLACES.includes(e.to_kind)) add(e.to_kind, e.to_id, e, 1);
      if (PLACES.includes(e.from_kind)) add(e.from_kind, e.from_id, e, -1);
    }
    return [...m.values()].map(({ bare, inAmt, inLb, ...r }) => ({ ...r, amt: round3(r.amt),
      lb: !bare ? round3(r.lb) : inAmt ? round3(r.amt * inLb / inAmt) : null })).filter(r => r.amt > 0);
  }

  const perOf = r => r.lb === null ? null : round3(r.lb / r.amt);
  const held = (place, id, item, unit) =>
    stock().find(r => r.place === place && r.place_id === (id ?? null) && r.key === item.trim().toLowerCase() && r.unit === unit);
  F.infos[F.RELINK] = { kind: "relink", role: "volunteer", name: "Ann Bell", email: "ann@example.com" };

  const fail = message => ({ data: null, error: { message } });
  const me = () => F.people.find(p => p.id === F.session?.user.id);
  const staff = () => !!me()?.active && me().role !== "driver";
  const member = () => !!me()?.active;
  const FOOD = new Set(["donors", "intakes", "lines", "products", "spots", "boxes", "events", "to_sort", "stock", "pickups", "food_in", "ledger", "visits"]);
  const sorted = id => F.events.filter(e => e.line_id === id).reduce((a, e) => a + e.amt, 0);

  // The report views.

  function foodIn() {
    return F.lines.map(l => {
      const i = F.intakes.find(x => x.id === l.intake_id);
      const d = F.donors.find(x => x.id === i.donor_id) ?? {};
      const evs = F.events.filter(e => e.line_id === l.id);
      const to = k => round3(evs.filter(e => e.to_kind === k).reduce((a, e) => a + e.amt * e.lb_per, 0));
      const sheet = l.how === "sheet" || !l.lb_per;
      return {
        on_date: i.on_date, intake_id: i.id, line_id: l.id, donor_id: i.donor_id,
        org: d.org ?? null, donor_kind: d.kind ?? null, address: d.address ?? null, contact: d.contact ?? null,
        item: l.item, kind: l.kind, other_kind: l.other_kind, how: l.how, qty: l.qty, unit: l.unit, per_pack: l.per_pack ?? null, pieces: l.per_pack ? l.qty * l.per_pack : null,
        lb_per: l.lb_per, lb: l.lb_per ? round3(l.qty * l.lb_per) : null,
        lb_to_store: sheet ? null : to("spot"), lb_to_boxes: sheet ? null : to("box"), lb_to_compost: sheet ? null : to("compost"),
        lb_left: sheet ? null : round3(Math.max(0, l.qty - sorted(l.id)) * l.lb_per),
      };
    });
  }

  function ledgerView() {
    const giver = d => d?.org?.trim() || d?.contact?.trim() || "no donor recorded";
    const spot = id => F.spots.find(x => x.id === id)?.name ?? null;
    const box = id => F.boxes.find(x => x.fridge_id === id)?.name ?? null;
    return F.events.map(e => {
      const l = F.lines.find(x => x.id === e.line_id);
      const i = l && F.intakes.find(x => x.id === l.intake_id);
      const d = i && F.donors.find(x => x.id === i.donor_id);
      const dr = F.drops.find(x => x.id === e.drop_id);
      const pk = F.pickups.find(x => x.id === e.pickup_id);
      const from = { line: `Intake from ${giver(d)}`, spot: spot(e.from_id), box: box(e.from_id) && `${box(e.from_id)} box`, compost: "Compost bin", adjust: "Count fix" }[e.from_kind];
      const to = { spot: spot(e.to_id), box: box(e.to_id) && `${box(e.to_id)} box`, compost: "Compost bin", clients: "Clients",
        fridge: dr?.fridge_name ?? box(e.to_id), pickup: pk?.who ? `Picked up by ${pk.who}` : "Picked up", adjust: "Count fix" }[e.to_kind];
      return {
        id: e.id, on_date: e.on_date, at: e.at, item: e.item, kind: e.kind, other_kind: e.other_kind, unit: e.unit, amt: e.amt,
        lb: e.lb_per ? round3(e.amt * e.lb_per) : null, from_kind: e.from_kind, to_kind: e.to_kind, how: e.how,
        from_name: from ?? null, to_name: to ?? null, by_name: F.people.find(x => x.id === e.by)?.name ?? null,
        drop_id: e.drop_id, drop_at: dr?.at ?? null, fridge_id: dr?.fridge_id ?? null, fridge_addr: dr?.fridge_addr ?? null,
        drop_org: dr?.org ?? null, drop_status: dr?.status ?? null, pickup_id: e.pickup_id,
      };
    });
  }

  function toSort() {
    return F.lines.filter(l => l.how !== "sheet").map(l => {
      const i = F.intakes.find(x => x.id === l.intake_id);
      const parts = F.events.filter(e => e.line_id === l.id).map(({ id, to_kind, to_id, amt }) => ({ id, to_kind, to_id, amt }));
      return { ...l, on_date: i.on_date, donor_id: i.donor_id, amt_left: round3(l.qty - sorted(l.id)), parts };
    }).filter(r => r.amt_left > 0);
  }

  // What the database's own checks and constraints refuse on insert.

  function refuse(table, row) {
    if (table === "donors" && !(row.org?.trim() || row.contact?.trim())) return 'new row violates check constraint "donors_check"';
    if (table === "spots" && !row.name?.trim()) return 'new row violates check constraint "spots_name_check"';
    if (table === "products" && F.products.some(p => p.upc === row.upc)) return 'duplicate key value violates unique constraint "products_pkey"';
    return null;
  }

  function query(table) {
    const ops = { filters: [], where: {} };
    const b = {
      select() { return b; },
      eq(c, v) { ops.where[c] = v; ops.filters.push(r => r[c] === v); return b; },
      is(c, v) { ops.filters.push(r => (r[c] ?? null) === v); return b; },
      gt(c, v) { ops.filters.push(r => r[c] > v); return b; },
      gte(c, v) { ops.where[`${c}>=`] = v; ops.filters.push(r => r[c] >= v); return b; },
      lte(c, v) { ops.where[`${c}<=`] = v; ops.filters.push(r => r[c] <= v); return b; },
      range(a, z) { ops.range = [a, z]; return b; },
      order(c, o) { ops.order = [c, o?.ascending !== false]; return b; },
      limit(n) { ops.limit = n; return b; },
      update(p) { ops.update = p; return b; },
      insert(row) { ops.insert = row; return b; },
      maybeSingle() { ops.single = true; return b; },
      single() { ops.single = true; return b; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    function run() {
      F.calls.push({ table, update: ops.update, insert: ops.insert, where: ops.where, range: ops.range });
      if (F.offline) return fail("TypeError: Failed to fetch");
      if (ops.update) {
        if (F.updateError) { const m = F.updateError; F.updateError = null; return fail(m); }
        if (FOOD.has(table) && !staff()) return fail(`permission denied for table ${table}`);
        if (table === "spots" && ops.update.removed_at && stock().some(r => r.place === "spot" && r.place_id === ops.where.id)) {
          return fail("Move everything out before you remove it.");
        }
        F[table].filter(r => ops.filters.every(f => f(r))).forEach(r => Object.assign(r, ops.update));
        return { data: null, error: null };
      }
      if (ops.insert) {
        if (F.insertError) { const m = F.insertError; F.insertError = null; return fail(m); }
        if (!staff()) return fail(`new row violates row-level security policy for table "${table}"`);
        const no = refuse(table, ops.insert);
        if (no) return fail(no);
        const row = { ...ops.insert };
        if (table !== "products") row.id = crypto.randomUUID();
        if (table === "donors") { row.aka ??= []; row.archived_at ??= null; }
        if (table === "spots") { row.kinds ??= []; row.counted_at ??= null; row.removed_at ??= null; }
        F[table].push(row);
        return { data: ops.single ? { ...row } : null, error: null };
      }
      const who = me();
      const allowed = who?.active && (!FOOD.has(table) || staff());
      const src = table === "to_sort" ? toSort() : table === "stock" ? stock() : table === "food_in" ? foodIn() : table === "ledger" ? ledgerView()
        : table === "drops" && who?.role === "driver" ? F.drops.filter(d => d.by === who.id) : F[table];
      let rows = allowed ? src.filter(r => ops.filters.every(f => f(r))) : [];
      if (ops.order) {
        const [c, up] = ops.order;
        rows = [...rows].sort((a, z) => (a[c] > z[c] ? 1 : -1) * (up ? 1 : -1));
      }
      if (ops.limit) rows = rows.slice(0, ops.limit);
      if (ops.range) rows = rows.slice(ops.range[0], ops.range[1] + 1);
      return { data: ops.single ? rows[0] ?? null : rows.map(r => structuredClone(r)), error: null };
    }
    return b;
  }

  // ── food functions ──

  function saveIntake({ p_date, p_donor, p_lines }) {
    if (!staff()) return fail("Only Seed's crew can log food.");
    if (!p_date || p_date > today) return fail("Pick a date that isn't in the future.");
    const d = F.donors.find(x => x.id === p_donor);
    if (!d) return fail("Pick who it's from.");
    if (!Array.isArray(p_lines) || !p_lines.length) return fail("Add at least one line.");
    if (p_lines.some(l => !["weigh", "count", "scan"].includes(l.how))) return fail("Each line is weighed, counted, or scanned.");
    const bad = p_lines.find(l => !l.item?.trim() || !(l.qty > 0) || (l.lb_per != null && !(l.lb_per > 0)) || (l.per_pack != null && !(l.per_pack > 0))
      || (l.kind === "other" && !l.other_kind?.trim())
      || (l.how === "weigh" ? l.unit !== "lb" || l.lb_per !== 1 : l.unit === "lb"));
    if (bad) return fail('new row violates check constraint "lines_check"');
    const id = crypto.randomUUID();
    F.intakes.unshift({ id, on_date: p_date, donor_id: p_donor, created_at: new Date().toISOString() });
    for (const l of p_lines) {
      F.lines.push({ id: nextId(F.lines), intake_id: id, item: l.item.trim(), kind: l.kind, other_kind: l.other_kind?.trim() || null,
        how: l.how, qty: l.qty, unit: l.unit.trim(), per_pack: l.per_pack ?? null, lb_per: l.lb_per ?? null, upc: l.upc?.trim() || null });
    }
    d.archived_at = null;
    return { data: id, error: null };
  }

  function mergeDonors({ p_keep, p_other }) {
    if (!staff()) return fail("Only Seed's crew can merge donors.");
    const d = F.donors.find(x => x.id === p_keep), o = F.donors.find(x => x.id === p_other);
    if (p_keep === p_other) return fail("Pick a different donor to merge.");
    if (!d || !o) return fail("That donor is gone.");
    F.intakes.filter(i => i.donor_id === p_other).forEach(i => { i.donor_id = p_keep; });
    d.aka = [...new Set([...(d.aka ?? []), ...(o.aka ?? []), o.org, o.contact].filter(s => s?.trim()))];
    for (const k of ["org", "kind", "address", "contact", "reach"]) d[k] = d[k]?.trim() || o[k];
    F.donors = F.donors.filter(x => x !== o);
    return { data: null, error: null };
  }

  // Fills a weight in on every unweighed line of that item in the same package,
  // and wherever that food has gone since.

  function setWeight({ p_line, p_lb_per }) {
    if (!staff()) return fail("Only Seed's crew can add weights.");
    if (!(p_lb_per > 0)) return fail("Type what one weighs.");
    const l = F.lines.find(x => x.id === p_line);
    if (!l) return fail("That line is gone.");
    if (l.lb_per) return fail("That already has a weight.");
    const same = x => x.item.toLowerCase() === l.item.toLowerCase() && x.unit === l.unit;
    const hit = F.lines.filter(x => !x.lb_per && same(x) && (x.per_pack ?? null) === (l.per_pack ?? null));
    hit.forEach(x => { x.lb_per = p_lb_per; });
    F.products.filter(x => !x.lb_per && same(x) && (x.per_pack ?? null) === (l.per_pack ?? null)).forEach(x => { x.lb_per = p_lb_per; });
    F.events.filter(e => !e.lb_per && same(e)).forEach(e => {
      if (!e.line_id || hit.some(x => x.id === e.line_id)) e.lb_per = p_lb_per;
    });
    F.drops.forEach(d => {
      const evs = F.events.filter(e => e.drop_id === d.id);
      if (evs.some(same)) d.lb = Math.round(evs.reduce((a, e) => a + e.amt * (e.lb_per ?? 0), 0) * 10) / 10;
    });
    return { data: hit.length, error: null };
  }

  function sortPart({ p_line, p_to, p_to_id, p_amt, p_name, p_addr }) {
    if (!staff()) return fail("Only Seed's crew can sort food.");
    const l = F.lines.find(x => x.id === p_line);
    if (!l) return fail("That line is gone.");
    if (!(p_amt > 0)) return fail("Type how much.");
    const left = round3(l.qty - sorted(l.id));
    if (left <= 0) return fail("This line is all sorted.");
    if (l.unit !== "lb" && p_amt > left) return fail(`Only ${left} left to sort.`);
    if (p_to === "spot" && !F.spots.some(s => s.id === p_to_id && !s.removed_at)) return fail("That spot is gone. Pick another.");
    if (p_to === "box") {
      const box = F.boxes.find(x => x.fridge_id === p_to_id);
      if (box?.state === "out") return fail("That box is out for delivery.");
      if (!box) {
        if (!p_name?.trim()) return fail("Which fridge is this box for?");
        F.boxes.push({ fridge_id: p_to_id, name: p_name.trim(), addr: p_addr?.trim() || null, state: "packing" });
      }
    }
    return { data: fromLine(l.id, p_amt, p_to, p_to_id), error: null };
  }

  function undoPart({ p_event }) {
    if (!staff()) return fail("Only Seed's crew can sort food.");
    const e = F.events.find(x => x.id === p_event && x.line_id);
    if (!e) return fail("That part is gone.");
    if (e.to_kind === "box" && boxShut(e.to_id)) return fail("That box is out for delivery.");
    if ((held(e.to_kind, e.to_id, e.item, e.unit)?.amt ?? 0) < e.amt) return fail("Some of it already moved on. Fix the count where it is now.");
    F.events = F.events.filter(x => x !== e);
    if (e.to_kind === "box") settleBox(e.to_id);
    return { data: null, error: null };
  }

  const boxShut = id => F.boxes.find(x => x.fridge_id === id)?.state === "out";

  // A box with nothing left goes back to packing.

  function settleBox(id) {
    const b = F.boxes.find(x => x.fridge_id === id);
    if (b && b.state !== "packing" && !stock().some(r => r.place === "box" && r.place_id === id)) Object.assign(b, { state: "packing", changed_at: new Date().toISOString() });
  }

  // A place food can go to. A fridge's box starts the first time food goes to it.

  function openPlace(kind, id, name, addr) {
    if (kind === "compost") return { id: null };
    if (kind === "spot") return F.spots.some(s => s.id === id && !s.removed_at) ? { id } : { error: "That spot is gone. Pick another." };
    if (kind !== "box") return { error: "Food can go to a spot, a fridge box, or compost." };
    const b = F.boxes.find(x => x.fridge_id === id);
    if (b?.state === "out") return { error: "That box is out for delivery." };
    if (!b) {
      if (!name?.trim()) return { error: "Which fridge is this box for?" };
      F.boxes.push({ fridge_id: id, name: name.trim(), addr: addr?.trim() || null, state: "packing", changed_at: new Date().toISOString() });
    }
    return { id };
  }

  function moveFood({ p_from, p_from_id, p_item, p_unit, p_to, p_to_id, p_amt, p_name, p_addr }) {
    if (!staff()) return fail("Only Seed's crew can move food.");
    if (!["spot", "box"].includes(p_from)) return fail("Food moves out of a spot or a box.");
    if (p_from === "box" && boxShut(p_from_id)) return fail("That box is out for delivery.");
    if (p_from === p_to && p_from_id === p_to_id) return fail("Pick somewhere else.");
    if (!(p_amt > 0)) return fail("Type how much.");
    const h = held(p_from, p_from_id, p_item, p_unit);
    if (!h) return fail("None of that is there.");
    if (p_unit !== "lb" && p_amt > h.amt) return fail(`Only ${h.amt} there.`);
    const to = openPlace(p_to, p_to_id, p_name, p_addr);
    if (to.error) return fail(to.error);
    const base = { item: h.item, kind: h.kind, other_kind: h.other_kind, unit: p_unit, lb_per: perOf(h) };
    if (p_amt > h.amt) ev({ ...base, amt: round3(p_amt - h.amt), from_kind: "adjust", to_kind: p_from, to_id: p_from_id });
    ev({ ...base, amt: p_amt, from_kind: p_from, from_id: p_from_id, to_kind: p_to, to_id: to.id });
    if (p_from === "box") settleBox(p_from_id);
    return { data: null, error: null };
  }

  function saveCount({ p_place, p_id, p_counts }) {
    if (!staff()) return fail("Only Seed's crew can count.");
    if (!["spot", "box"].includes(p_place)) return fail("Count a spot or a box.");
    if (p_place === "box" && boxShut(p_id)) return fail("That box is out for delivery.");
    if (p_place === "spot" && !F.spots.some(x => x.id === p_id && !x.removed_at)) return fail("That spot is gone.");
    for (const c of p_counts) {
      if (!(c.amt >= 0)) return fail("Counts can't be below zero.");
      const h = held(p_place, p_id, c.item, c.unit);
      if (!h) continue;
      const d = round3(c.amt - h.amt);
      const base = { item: h.item, kind: h.kind, other_kind: h.other_kind, unit: c.unit, lb_per: perOf(h) };
      if (d < 0) ev({ ...base, amt: -d, from_kind: p_place, from_id: p_id, to_kind: p_place === "spot" ? "clients" : "adjust", how: p_place === "spot" ? "count" : null });
      if (d > 0) ev({ ...base, amt: d, from_kind: "adjust", to_kind: p_place, to_id: p_id });
    }
    if (p_place === "box") settleBox(p_id);
    else F.spots.find(x => x.id === p_id).counted_at = new Date().toISOString();
    return { data: null, error: null };
  }

  function scanOut({ p_spot, p_item, p_unit, p_amt = 1 }) {
    if (!staff()) return fail("Only Seed's crew can scan out.");
    const h = held("spot", p_spot, p_item, p_unit);
    if (!h || h.amt < p_amt) return fail("The count says that spot has none left.");
    ev({ item: h.item, kind: h.kind, other_kind: h.other_kind, unit: p_unit, lb_per: perOf(h), amt: p_amt,
      from_kind: "spot", from_id: p_spot, to_kind: "clients", how: "scan" });
    return { data: null, error: null };
  }

  function setBox({ p_fridge, p_state }) {
    if (!member()) return fail("Sign in first.");
    const b = F.boxes.find(x => x.fridge_id === p_fridge);
    if (!b) return fail("That box is gone.");
    if (b.state === p_state) return { data: null, error: null };
    if (!staff() && b.state === "out" && p_state === "ready") {
      if (b.taken_by !== me().id) return fail("You can only put back a box you took.");
    } else if (!staff() && !(b.state === "ready" && p_state === "out")) return fail("Drivers can only pick up ready boxes.");
    const ok = [["packing", "ready"], ["ready", "packing"], ["ready", "out"], ["out", "ready"]].some(([a, z]) => a === b.state && z === p_state);
    if (!ok) return fail("A box goes packing, then ready, then out.");
    if (p_state === "ready" && !stock().some(r => r.place === "box" && r.place_id === p_fridge)) return fail("Pack something first.");
    Object.assign(b, { state: p_state, taken_by: p_state === "out" ? me().id : null, changed_at: new Date().toISOString() });
    return { data: null, error: null };
  }

  function boxesGoing() {
    if (!member()) return fail("Sign in first.");
    const all = stock();
    return { data: F.boxes.filter(b => b.state === "ready" || b.state === "out").sort((a, z) => a.name.localeCompare(z.name)).map(b => ({
      fridge_id: b.fridge_id, name: b.name, addr: b.addr, state: b.state,
      taken_by: F.people.find(p => p.id === b.taken_by)?.name ?? null, mine: !!b.taken_by && b.taken_by === me().id,
      lines: all.filter(r => r.place === "box" && r.place_id === b.fridge_id).sort((a, z) => a.item.localeCompare(z.item))
        .map(({ item, kind, other_kind, unit, amt, lb }) => ({ item, kind, other_kind, unit, amt, lb })),
    })), error: null };
  }

  function closeDrop({ p_fridge, p_status, p_photo, p_skip = [], p_checks = {}, p_note = null }) {
    if (!member()) return fail("Sign in first.");
    const b = F.boxes.find(x => x.fridge_id === p_fridge);
    if (!b || b.state !== "out" || !(staff() || b.taken_by === me().id)) return fail("You're not carrying a box for this one.");
    if (!["stocked", "low", "empty"].includes(p_status)) return fail("Say how full it is now.");
    if (!String(p_photo ?? "").startsWith(p_fridge + "/")) return fail("A photo is required to close.");
    const id = crypto.randomUUID();
    const skip = new Set((p_skip ?? []).map(k => `${k.item.trim().toLowerCase()}|${k.unit}`));
    let lb = 0;
    for (const r of stock().filter(r => r.place === "box" && r.place_id === p_fridge && !skip.has(`${r.key}|${r.unit}`))) {
      ev({ item: r.item, kind: r.kind, other_kind: r.other_kind, unit: r.unit, lb_per: perOf(r), amt: r.amt,
        from_kind: "box", from_id: p_fridge, to_kind: "fridge", to_id: p_fridge, drop_id: id });
      lb += r.lb;
    }
    F.drops.unshift({ id, fridge_id: p_fridge, fridge_name: b.name, fridge_addr: b.addr, on_date: today, at: new Date().toISOString(),
      by: me().id, org: me().org ?? null, status: p_status, photo: p_photo, checks: p_checks ?? {}, note: p_note?.trim() || null,
      lb: Math.round(lb * 10) / 10, map_posted_at: null, map_error: null });
    Object.assign(b, { state: "packing", taken_by: null, changed_at: new Date().toISOString() });
    return { data: id, error: null };
  }

  function compostPickup({ p_lb = null, p_who = null }) {
    if (!staff()) return fail("Only Seed's crew can close out compost.");
    const bin = stock().filter(r => r.place === "compost");
    if (!bin.length) return fail("The compost bin is empty.");
    if (p_lb !== null && p_lb < 0) return fail("Weight can't be below zero.");
    const est = bin.reduce((a, r) => a + (r.lb ?? 0), 0);
    if (p_lb === null && bin.every(r => r.lb === null)) return fail("Nothing in the bin has a weight yet. Weigh it and type the pounds.");
    const id = crypto.randomUUID();
    F.pickups.unshift({ id, on_date: today, at: new Date().toISOString(), lb: Math.round((p_lb ?? est) * 10) / 10, who: p_who?.trim() || null, by: me().id });
    for (const r of bin) {
      ev({ item: r.item, kind: r.kind, other_kind: r.other_kind, unit: r.unit, lb_per: perOf(r), amt: r.amt,
        from_kind: "compost", to_kind: "pickup", pickup_id: id });
    }
    return { data: id, error: null };
  }

  async function rpc(fn, args) {
    F.calls.push({ rpc: fn, args: structuredClone(args) });
    if (F.offline) return fail("TypeError: Failed to fetch");
    if (F.rpcError) { const m = F.rpcError; F.rpcError = null; return fail(m); }
    const invite = (code, extra) => {
      F.invites.push({ code, label: null, role: null, person_id: null, claimed_at: null, expires_at: soon, created_at: new Date().toISOString(), ...extra });
      return { data: code, error: null };
    };
    if (fn === "invite_info") return { data: F.infos[args.p_code] ?? null, error: null };
    if (fn === "make_invite") return invite("c".repeat(64), { role: args.p_role, label: args.p_label });
    if (fn === "make_link") return invite("d".repeat(64), { person_id: args.p_person });
    if (fn === "cancel_invite") { F.invites = F.invites.filter(i => i.code !== args.p_code); return { data: null, error: null }; }
    if (fn === "save_intake") return saveIntake(args);
    if (fn === "merge_donors") return mergeDonors(args);
    if (fn === "set_weight") return setWeight(args);
    if (fn === "sort_part") return sortPart(args);
    if (fn === "undo_part") return undoPart(args);
    if (fn === "move_food") return moveFood(args);
    if (fn === "save_count") return saveCount(args);
    if (fn === "scan_out") return scanOut(args);
    if (fn === "set_box") return setBox(args);
    if (fn === "boxes_going") return boxesGoing();
    if (fn === "close_drop") return closeDrop(args);
    if (fn === "compost_pickup") return compostPickup(args);
    return fail(`no rpc ${fn}`);
  }

  window.supabase = {
    createClient: () => ({
      from: query,
      rpc,
      storage: {
        from: bucket => ({
          upload: async (path, file, opts) => {
            F.calls.push({ upload: path, bucket, type: opts?.contentType, size: file?.size });
            if (F.offline) return fail("Failed to fetch");
            if (!member()) return fail("new row violates row-level security policy");
            if (F.uploads.some(u => u.bucket === bucket && u.path === path)) return fail("The resource already exists");
            F.uploads.push({ bucket, path, size: file?.size, type: opts?.contentType });
            return { data: { path }, error: null };
          },
        }),
      },
      auth: {
        getSession: async () => ({ data: { session: F.session } }),
        signInWithPassword: async ({ email, password }) => {
          F.calls.push({ signIn: email });
          if (F.offline) return fail("Failed to fetch");
          const u = F.users.find(x => x.email === email && x.password === password);
          if (!u) return fail("Invalid login credentials");
          F.session = { user: { id: u.id, email } };
          return { data: { session: F.session }, error: null };
        },
        signOut: async opts => { F.calls.push({ signOut: opts }); F.signedOutElsewhere(); return { error: null }; },
        onAuthStateChange: cb => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      },
    }),
  };

  // The claim Edge Function, and with fakeWeb on, the fridge map and Open Food Facts.

  const realFetch = window.fetch.bind(window);
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (F.fakeWeb && u.startsWith("http://map.test/rest/v1/")) {
      F.calls.push({ map: u, method: opts.method ?? "GET", headers: opts.headers });
      if (F.offline) throw new TypeError("Failed to fetch");
      return json(200, u.includes("/fridges?") ? F.map.fridges : F.map.reports);
    }
    if (F.fakeWeb && u.startsWith("https://world.openfoodfacts.org/")) {
      const upc = u.match(/product\/(\d+)/)?.[1];
      F.calls.push({ off: upc });
      const p = F.off[upc];
      return p ? json(200, { status: 1, product: p }) : json(404, { status: 0 });
    }
    if (!u.endsWith("/functions/v1/claim")) return realFetch(url, opts);
    const body = JSON.parse(opts.body);
    F.calls.push({ claim: body, headers: opts.headers });
    if (F.offline) throw new TypeError("Failed to fetch");
    if (F.claim) { const c = F.claim; F.claim = null; return json(c.status, c.body); }
    if (body.code === F.RELINK) {
      F.users.find(x => x.id === VOL).password = body.password;
      return json(200, { email: "ann@example.com" });
    }
    const id = `aaaaaaaa-0000-0000-0000-0000000000${10 + F.users.length}`;
    const email = body.email.trim().toLowerCase();
    F.users.push({ id, email, password: body.password });
    F.people.push({ id, name: body.name, email, role: "volunteer", active: true });
    return json(200, { email });
  };

  Object.defineProperty(navigator, "clipboard", { value: { writeText: async t => { F.clipboard = t; } }, configurable: true });
})();
