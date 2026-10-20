// Stands in for supabase-js in the browser tests. Tables are plain arrays in
// window.FAKE and every call lands in FAKE.calls. Row rules are not modelled
// here beyond "a turned-off person reads nothing"; tests/sql covers them.

(() => {
  const ADMIN = "aaaaaaaa-0000-0000-0000-000000000001";
  const VOL = "aaaaaaaa-0000-0000-0000-000000000002";
  const soon = new Date(Date.now() + 5 * 864e5).toISOString();
  const listeners = [];

  const F = window.FAKE = {
    ADMIN, VOL,
    NEW: "1".repeat(64), RELINK: "2".repeat(64), USED: "3".repeat(64),
    session: null,
    offline: false,
    claim: null,
    rpcError: null,
    updateError: null,
    clipboard: null,
    calls: [],
    users: [
      { id: ADMIN, email: "eliz@example.com", password: "adminpass" },
      { id: VOL, email: "ann@example.com", password: "annpass12" },
    ],
    people: [
      { id: ADMIN, name: "Elizabeth Ward", email: "eliz@example.com", role: "admin", active: true },
      { id: VOL, name: "Ann Bell", email: "ann@example.com", role: "volunteer", active: true },
      { id: "aaaaaaaa-0000-0000-0000-000000000003", name: '<img src=x onerror="window.PWNED=1">', email: "x@example.com", role: "volunteer", active: true },
    ],
    invites: [
      { code: "b".repeat(64), label: "Bo", role: "volunteer", person_id: null, claimed_at: null, expires_at: soon, created_at: new Date().toISOString() },
    ],
    infos: {},
    signedOutElsewhere() { F.session = null; listeners.forEach(l => l("SIGNED_OUT", null)); },
  };
  F.infos[F.NEW] = { kind: "new", role: "volunteer", name: null, email: null };
  F.infos[F.RELINK] = { kind: "relink", role: "volunteer", name: "Ann Bell", email: "ann@example.com" };

  const fail = message => ({ data: null, error: { message } });

  function query(table) {
    const ops = { filters: [], where: {} };
    const b = {
      select() { return b; },
      eq(c, v) { ops.where[c] = v; ops.filters.push(r => r[c] === v); return b; },
      is(c, v) { ops.filters.push(r => (r[c] ?? null) === v); return b; },
      gt(c, v) { ops.filters.push(r => r[c] > v); return b; },
      order(c, o) { ops.order = [c, o?.ascending !== false]; return b; },
      update(p) { ops.update = p; return b; },
      maybeSingle() { ops.single = true; return b; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    function run() {
      F.calls.push({ table, update: ops.update, where: ops.where });
      if (F.offline) return fail("TypeError: Failed to fetch");
      if (ops.update) {
        if (F.updateError) { const m = F.updateError; F.updateError = null; return fail(m); }
        F[table].filter(r => ops.filters.every(f => f(r))).forEach(r => Object.assign(r, ops.update));
        return { data: null, error: null };
      }
      const me = F.people.find(p => p.id === F.session?.user.id);
      let rows = me?.active ? F[table].filter(r => ops.filters.every(f => f(r))) : [];
      if (ops.order) {
        const [c, up] = ops.order;
        rows = [...rows].sort((a, z) => (a[c] > z[c] ? 1 : -1) * (up ? 1 : -1));
      }
      return { data: ops.single ? rows[0] ?? null : rows.map(r => ({ ...r })), error: null };
    }
    return b;
  }

  async function rpc(fn, args) {
    F.calls.push({ rpc: fn, args });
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

  // The claim Edge Function.

  const realFetch = window.fetch.bind(window);
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  window.fetch = async (url, opts) => {
    if (!String(url).endsWith("/functions/v1/claim")) return realFetch(url, opts);
    const body = JSON.parse(opts.body);
    F.calls.push({ claim: body, headers: opts.headers });
    if (F.offline) throw new TypeError("Failed to fetch");
    if (F.claim) { const c = F.claim; F.claim = null; return json(c.status, c.body); }
    if (body.code === F.RELINK) {
      F.users.find(u => u.id === VOL).password = body.password;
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
