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
      { id: S.f1, name: "Store fridge 1", kinds: ["refrig", "meat", "frozen"], removed_at: null },
      { id: S.f2, name: "Store fridge 2", kinds: ["produce"], removed_at: null },
      { id: S.bread, name: "Bread rack", kinds: ["bakery"], removed_at: null },
      { id: S.dry, name: "Dry goods shelf", kinds: ["grocery"], removed_at: null },
      { id: S.hyg, name: "Hygiene shelf", kinds: ["nonfood"], removed_at: null },
    ],
    boxes: [
      { fridge_id: M.river, name: "Riverside Fridge", addr: "100 River St", state: "out" },
    ],
    events: [
      { id: 1, line_id: 8, amt: 15, to_kind: "spot", to_id: S.f2 },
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
  F.infos[F.RELINK] = { kind: "relink", role: "volunteer", name: "Ann Bell", email: "ann@example.com" };

  const fail = message => ({ data: null, error: { message } });
  const me = () => F.people.find(p => p.id === F.session?.user.id);
  const staff = () => !!me()?.active && me().role !== "driver";
  const FOOD = new Set(["donors", "intakes", "lines", "products", "spots", "boxes", "events", "to_sort"]);
  const round3 = n => Math.round(n * 1000) / 1000;
  const nextId = rows => Math.max(0, ...rows.map(r => r.id)) + 1;
  const sorted = id => F.events.filter(e => e.line_id === id).reduce((a, e) => a + e.amt, 0);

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
      order(c, o) { ops.order = [c, o?.ascending !== false]; return b; },
      limit(n) { ops.limit = n; return b; },
      update(p) { ops.update = p; return b; },
      insert(row) { ops.insert = row; return b; },
      maybeSingle() { ops.single = true; return b; },
      single() { ops.single = true; return b; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    function run() {
      F.calls.push({ table, update: ops.update, insert: ops.insert, where: ops.where });
      if (F.offline) return fail("TypeError: Failed to fetch");
      if (ops.update) {
        if (F.updateError) { const m = F.updateError; F.updateError = null; return fail(m); }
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
        if (table === "spots") { row.kinds ??= []; row.removed_at ??= null; }
        F[table].push(row);
        return { data: ops.single ? { ...row } : null, error: null };
      }
      const who = me();
      const allowed = who?.active && (!FOOD.has(table) || staff());
      let rows = allowed ? (table === "to_sort" ? toSort() : F[table]).filter(r => ops.filters.every(f => f(r))) : [];
      if (ops.order) {
        const [c, up] = ops.order;
        rows = [...rows].sort((a, z) => (a[c] > z[c] ? 1 : -1) * (up ? 1 : -1));
      }
      if (ops.limit) rows = rows.slice(0, ops.limit);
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
    const bad = p_lines.find(l => !l.item?.trim() || !(l.qty > 0) || !(l.lb_per > 0)
      || (l.kind === "other" && !l.other_kind?.trim())
      || (l.how === "weigh" ? l.unit !== "lb" || l.lb_per !== 1 : l.unit === "lb"));
    if (bad) return fail('new row violates check constraint "lines_check"');
    const id = crypto.randomUUID();
    F.intakes.unshift({ id, on_date: p_date, donor_id: p_donor, created_at: new Date().toISOString() });
    for (const l of p_lines) {
      F.lines.push({ id: nextId(F.lines), intake_id: id, item: l.item.trim(), kind: l.kind, other_kind: l.other_kind?.trim() || null,
        how: l.how, qty: l.qty, unit: l.unit, lb_per: l.lb_per, upc: l.upc?.trim() || null });
    }
    d.archived_at = null;
    return { data: id, error: null };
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
    const id = nextId(F.events);
    F.events.push({ id, line_id: l.id, amt: p_amt, to_kind: p_to, to_id: p_to === "compost" ? null : p_to_id });
    return { data: id, error: null };
  }

  function undoPart({ p_event }) {
    if (!staff()) return fail("Only Seed's crew can sort food.");
    const e = F.events.find(x => x.id === p_event && x.line_id);
    if (!e) return fail("That part is gone.");
    if (e.to_kind === "box" && F.boxes.find(x => x.fridge_id === e.to_id)?.state === "out") return fail("That box is out for delivery.");
    F.events = F.events.filter(x => x !== e);
    return { data: null, error: null };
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
    if (fn === "sort_part") return sortPart(args);
    if (fn === "undo_part") return undoPart(args);
    return fail(`no rpc ${fn}`);
  }

  window.supabase = {
    createClient: () => ({
      from: query,
      rpc,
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
      F.calls.push({ map: u, headers: opts.headers });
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
