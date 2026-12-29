// Seed Theater. Signing in, join links, people, the tabs, and putting the app
// on a phone's home screen. Intake and Sort live in intake.js, Fridges and
// Drop-off in fridges.js, Store in store.js, Reports in reports.js. Today and
// Donors are still in the mockup.

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const firstName = n => String(n ?? "").trim().split(/\s+/)[0];
const day = iso => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CFG = window.SEED_CONFIG ?? {};
const sb = CFG.url
  ? supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "seed-auth" } })
  : null;

const state = { me: null, people: [], invites: [] };


// ── small parts ─────────────────────────────────────────────────────────────

// Browser storage can throw in private windows. These never do.

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove("show"), 2400);
}

function openSheet(html, after) {
  $("#sheetBody").innerHTML = html;
  $("#sheetBg").classList.add("show");
  $("#sheet").classList.add("show");
  after?.($("#sheetBody"));
}

function closeSheet() {
  camOff();
  $("#sheetBg").classList.remove("show");
  $("#sheet").classList.remove("show");
}

function show(html, after) {
  $("#view").innerHTML = html;
  after?.($("#view"));
  window.scrollTo(0, 0);
}

const busy = (b, text) => { b.disabled = true; b.textContent = text; };
const unbusy = (b, text) => { b.disabled = false; b.textContent = text; };

function pwField(id, auto) {
  return `<div class="pw"><input class="t" id="${id}" type="password" autocomplete="${auto}" required>
    <button type="button" data-peek="${id}">Show</button></div>`;
}

function bindPeek(root) {
  root.querySelectorAll("[data-peek]").forEach(b => b.onclick = () => {
    const input = $("#" + b.dataset.peek);
    const hide = input.type === "text";
    input.type = hide ? "password" : "text";
    b.textContent = hide ? "Show" : "Hide";
  });
}

function failed(msg, retry) {
  show(`<h1>Can't reach Seed</h1><p class="sub">${esc(msg)}</p><button class="btn" id="again">Try again</button>`,
    v => $("#again", v).onclick = retry);
}

// Asks the browser not to clear Seed's storage, which is what keeps people signed in.

const keep = () => navigator.storage?.persist?.().catch(() => {});

const clearJoin = () => history.replaceState(null, "", location.pathname + location.hash);


// ── who is here ─────────────────────────────────────────────────────────────

async function boot() {
  $("#meBtn").hidden = true;
  state.me = null;
  closeSheet();
  tabs();
  banner();
  if (!sb) return show(`<h1>Not connected yet</h1><p class="sub">Put Seed's Supabase address and public key in config.js.</p>`);

  const code = new URLSearchParams(location.search).get("join");
  if (code) return join(code);

  const { data: { session } } = await sb.auth.getSession();
  if (!session) return login();
  if (state.lastId !== session.user.id) { forget(); state.lastId = session.user.id; }

  // The saved copy of "me" lets the app open where there's no signal.

  const { data: me, error } = await sb.from("people").select("*").eq("id", session.user.id).maybeSingle();
  if (error) {
    const saved = store.get("seed.me");
    if (saved?.id !== session.user.id) return failed("Check your signal and try again.", boot);
    state.me = saved;
  } else if (!me) {
    store.del("seed.me");
    return off();
  } else {
    state.me = me;
    store.set("seed.me", me);
  }
  start();
}

function start() {
  const b = $("#meBtn");
  b.textContent = firstName(state.me.name).slice(0, 1).toUpperCase() || "?";
  b.setAttribute("aria-label", `${state.me.name}, menu`);
  b.hidden = false;
  b.onclick = menu;
  banner();
  route();
}

// Drivers only ever see Drop-off.

function route() {
  if (!state.me) return;
  closeSheet();
  tabs();
  const h = location.hash;
  if (state.me.role === "driver") return dropoff();
  if (h === "#people" && state.me.role === "admin") return people();
  if (h === "#intake") return intake();
  if (h === "#sort") return sort();
  if (h === "#donors") return donorsPage();
  if (h === "#store") return storePage();
  if (h.startsWith("#spot-")) return spotPage();
  if (h === "#fridges") return fridges();
  if (h.startsWith("#fridge-")) return fridgePage();
  if (h === "#dropoff") return dropoff();
  if (h === "#reports") return reports();
  home();
}

const forget = () => { forgetFood(); forgetTrip(); };

// Staff get a tab for each screen that's built. Drivers get no tabs.

function tabs() {
  const nav = $("#tabs");
  const staff = !!state.me && state.me.role !== "driver";
  nav.hidden = !staff;
  document.body.classList.toggle("nav", staff);
  document.body.classList.toggle("driver", state.me?.role === "driver");
  if (!staff) return;
  const h = location.hash;
  const on = h === "#sort" ? "#intake" : h.startsWith("#fridge-") ? "#fridges" : h.startsWith("#spot-") ? "#store"
    : ["#intake", "#store", "#fridges", "#dropoff", "#reports", "#donors", "#people"].includes(h) ? h : "#";
  const n = food.waiting.length;
  const tab = (href, icon, label, extra = "", cls = "") =>
    `<a href="${href}" class="${on === href ? "on" : ""} ${cls}"><span class="i" aria-hidden="true">${icon}</span>${label}${extra}</a>`;
  nav.innerHTML = `<div class="in">
    ${tab("#", "⌂\uFE0E", "Home")}
    ${tab("#intake", "＋", "Intake", `<span class="nb" aria-label="${n} to sort">${n || ""}</span>`)}
    ${tab("#store", "▦", "Store")}
    ${tab("#fridges", "▣", "Fridges")}
    ${tab("#dropoff", "➜", "Drop-off")}
    ${tab("#reports", "▤", "Reports")}
    ${tab("#donors", "♡\uFE0E", "Donors", "", "side-only")}
    ${state.me.role === "admin" ? tab("#people", "☺\uFE0E", "People", "", "side-only") : ""}
  </div>`;
}

const roleText = r => r === "admin" ? "an admin" : r === "driver" ? "a driver" : "a volunteer";

function off() {
  show(`<h1>Your access is off</h1>
    <p class="sub">Ask an admin at Seed to turn it back on. Then they can send you a new sign-in link.</p>
    <button class="btn alt" id="out">Sign out</button>`, v => $("#out", v).onclick = signOut);
}

async function signOut() {
  state.me = null;
  forget();
  closeSheet();
  await sb.auth.signOut({ scope: "local" }).catch(() => {});
  store.del("seed.me");
  history.replaceState(null, "", location.pathname);
  boot();
}


// ── signing in ──────────────────────────────────────────────────────────────

function login(msg = "") {
  show(`<h1>Sign in</h1>
    <form id="f" novalidate>
      <label class="f" for="em">Email</label>
      <input class="t" id="em" type="email" autocomplete="username" inputmode="email" required>
      <label class="f" for="pw">Password</label>
      ${pwField("pw", "current-password")}
      <p class="err" id="err">${esc(msg)}</p>
      <button class="btn" id="go">Sign in</button>
    </form>
    <p class="small muted">Forgot your password? Ask an admin at Seed for a new sign-in link.</p>`, v => {
    bindPeek(v);
    $("#f", v).onsubmit = async e => {
      e.preventDefault();
      const email = $("#em").value.trim();
      const password = $("#pw").value;
      if (!email || !password) return ($("#err").textContent = "Type your email and password.");
      busy($("#go"), "Signing in…");
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        unbusy($("#go"), "Sign in");
        $("#err").textContent = /fetch|network/i.test(error.message)
          ? "Can't reach Seed. Check your signal."
          : "That email and password don't match.";
        return;
      }
      keep();
      boot();
    };
  });
}

// A join link is /?join=<code>. It either makes a new account or sets a new
// password for someone who already has one.

async function join(code) {
  show(`<p class="muted">Opening your link…</p>`);
  const { data: info, error } = await sb.rpc("invite_info", { p_code: code });
  if (error) return failed("Check your signal and open the link again.", () => join(code));
  if (!info) {
    return show(`<h1>This link doesn't work anymore</h1>
      <p class="sub">It was already used or ran out. Ask whoever sent it for a new one.</p>
      <button class="btn alt" id="have">I already have a password</button>`,
      v => $("#have", v).onclick = () => { clearJoin(); login(); });
  }

  const relink = info.kind === "relink";
  show(relink ? `
    <h1>Hi, ${esc(firstName(info.name))}</h1>
    <p class="sub">Pick a new password. This signs you out anywhere else you were signed in.</p>
    <form id="f" novalidate>
      <label class="f" for="em">Email</label>
      <input class="t" id="em" type="email" autocomplete="username" value="${esc(info.email)}" readonly>
      <label class="f" for="pw">New password</label>
      ${pwField("pw", "new-password")}
      <p class="small muted">At least 8 characters.</p>
      <p class="err" id="err"></p>
      <button class="btn" id="go">Save and sign in</button>
    </form>` : `
    <h1>Welcome to Seed Theater</h1>
    <p class="sub">You're joining as ${info.role === "admin" ? "an admin" : "a volunteer"}.</p>
    <form id="f" novalidate>
      <label class="f" for="nm">Your name</label>
      <input class="t" id="nm" autocomplete="name" maxlength="60" required>
      <label class="f" for="em">Email</label>
      <input class="t" id="em" type="email" autocomplete="username" inputmode="email" required>
      <label class="f" for="pw">Pick a password</label>
      ${pwField("pw", "new-password")}
      <p class="small muted">At least 8 characters. Use this email and password if you ever have to sign in again.</p>
      <p class="err" id="err"></p>
      <button class="btn" id="go">Join</button>
    </form>`, v => {
    bindPeek(v);
    $("#f", v).onsubmit = async e => {
      e.preventDefault();
      const password = $("#pw").value;
      const body = { code, password };
      if (!relink) Object.assign(body, { name: $("#nm").value.trim(), email: $("#em").value.trim() });
      const problem = !relink && !body.name ? "Type your name."
        : !relink && !EMAIL.test(body.email) ? "That email doesn't look right."
        : password.length < 8 ? "Use at least 8 characters."
        : "";
      if (problem) return ($("#err").textContent = problem);

      const label = $("#go").textContent;
      busy($("#go"), "Saving…");
      let out;
      try {
        const res = await fetch(`${CFG.url}/functions/v1/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: CFG.anonKey, Authorization: `Bearer ${CFG.anonKey}` },
          body: JSON.stringify(body),
        });
        out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || "Something went wrong. Try again.");
      } catch (x) {
        unbusy($("#go"), label);
        $("#err").textContent = x instanceof TypeError ? "Can't reach Seed. Check your signal." : x.message;
        return;
      }

      clearJoin();
      const { error } = await sb.auth.signInWithPassword({ email: out.email, password });
      if (error) return login("Your password is saved. Sign in with it.");
      keep();
      boot();
    };
  });
}


// ── home and menu ───────────────────────────────────────────────────────────

// Home stands in for Today until that screen moves in. Drivers never see it.

async function home() {
  const role = state.me.role;
  const html = () => `<h1>Hi, ${esc(firstName(state.me.name))}</h1>
    <p class="sub">You're signed in as ${roleText(role)}.</p>
    <div class="btns acts"><a class="btn" href="#intake">＋ New intake</a><a class="btn alt" href="#dropoff">Drop-off</a></div>
    ${waitingNote()}
    <a class="card hit" href="#donors" style="margin-top:12px">
      <div class="nm">Donors</div>
      <div class="small muted">Everyone who gives food. Edit names, addresses, and contacts.</div>
    </a>
    ${role === "admin" ? `<a class="card hit" href="#people">
      <div class="nm">People</div>
      <div class="small muted">Invite volunteers and admins. Send someone a new sign-in link.</div>
    </a>` : ""}
    <div class="note narrow">Today's appointments move in from the mockup next.</div>`;
  show(html());
  try { await loadFood(["waiting"]); } catch { return; }
  if (state.me && (location.hash === "" || location.hash === "#")) paint(html());
}

function menu() {
  const admin = state.me.role === "admin";
  openSheet(`<h1>${esc(state.me.name)}</h1>
    <p class="sub">${esc(state.me.email)} · ${{ admin: "Admin", volunteer: "Volunteer", driver: "Driver" }[state.me.role]}</p>
    <div class="stack">
      <button class="btn alt" id="mHome">Home</button>
      ${admin ? `<button class="btn alt" id="mPeople">People</button>` : ""}
      <button class="btn alt" id="mOut">Sign out</button>
    </div>`, s => {
    $("#mHome", s).onclick = () => { closeSheet(); location.hash = ""; route(); };
    $("#mPeople", s)?.addEventListener("click", () => { closeSheet(); location.hash = "#people"; });
    $("#mOut", s).onclick = signOut;
  });
}


// ── people (admins) ─────────────────────────────────────────────────────────

const ROLE_HELP = {
  volunteer: "Volunteers log food, boxes and drop-offs.",
  admin: "Admins also invite people and turn access on and off.",
};

async function people() {
  show(`<p class="muted">Loading people…</p>`);
  const [p, i] = await Promise.all([
    sb.from("people").select("*").order("name"),
    sb.from("invites").select("*").is("claimed_at", null).gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ]);
  if (p.error || i.error) return failed("Check your signal and try again.", people);
  state.people = p.data;
  state.invites = i.data;
  drawPeople();
}

function drawPeople() {
  const byId = Object.fromEntries(state.people.map(x => [x.id, x]));
  const crew = [...state.people].sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name));
  const who = inv => inv.person_id ? `New sign-in link for ${byId[inv.person_id]?.name ?? "someone"}` : (inv.label || "No name given");

  show(`<h1>People</h1>
    <p class="sub">${ROLE_HELP.admin} ${ROLE_HELP.volunteer}</p>
    <button class="btn" id="invite">Invite someone</button>
    ${state.invites.length ? `<h2>Links not used yet</h2><div class="card">${state.invites.map(inv => `
      <div class="line">
        <div class="grow">
          <div class="nm">${esc(who(inv))}</div>
          <div class="small muted">${inv.person_id ? "" : inv.role === "admin" ? "Admin · " : "Volunteer · "}runs out ${day(inv.expires_at)}</div>
        </div>
        <button class="btn alt slim fit" data-send="${esc(inv.code)}">Send</button>
        <button class="x" aria-label="Cancel this link" data-cancel="${esc(inv.code)}">×</button>
      </div>`).join("")}</div>` : ""}
    <h2>Crew</h2>
    <div class="card">${crew.map(x => `
      <div class="line hit" data-person="${esc(x.id)}">
        <div class="grow"><div class="nm">${esc(x.name)}</div><div class="small muted">${esc(x.email)}</div></div>
        ${x.id === state.me.id ? `<span class="pill p-blue">You</span>` : ""}
        ${!x.active ? `<span class="pill p-clay">Off</span>`
          : x.role === "admin" ? `<span class="pill p-green">Admin</span>`
          : x.role === "driver" ? `<span class="pill p-blue">Driver${x.org ? ` · ${esc(x.org)}` : ""}</span>`
          : `<span class="pill p-gray">Volunteer</span>`}
      </div>`).join("")}</div>`, v => {
    $("#invite", v).onclick = inviteSheet;
    v.querySelectorAll("[data-send]").forEach(b => b.onclick = () => {
      const inv = state.invites.find(x => x.code === b.dataset.send);
      linkSheet(inv.code, inv.person_id ? byId[inv.person_id]?.name : inv.label, inv.expires_at);
    });
    v.querySelectorAll("[data-cancel]").forEach(b => b.onclick = async () => {
      const { error } = await sb.rpc("cancel_invite", { p_code: b.dataset.cancel });
      if (error) return toast(error.message);
      toast("Link cancelled");
      people();
    });
    v.querySelectorAll("[data-person]").forEach(r => r.onclick = () => personSheet(r.dataset.person));
  });
}

function inviteSheet() {
  let role = "volunteer";
  openSheet(`<h1>Invite someone</h1>
    <label class="f" for="iname">Their name, for your list</label>
    <input class="t" id="iname" maxlength="60" autocomplete="off">
    <label class="f">They join as</label>
    <div class="seg" id="irole"><button data-v="volunteer" class="on">Volunteer</button><button data-v="admin">Admin</button></div>
    <p class="small muted" id="ihelp">${ROLE_HELP.volunteer}</p>
    <button class="btn" id="imake">Make link</button>`, s => {
    s.querySelectorAll("#irole button").forEach(b => b.onclick = () => {
      role = b.dataset.v;
      s.querySelectorAll("#irole button").forEach(x => x.classList.toggle("on", x === b));
      $("#ihelp", s).textContent = ROLE_HELP[role];
    });
    $("#imake", s).onclick = async () => {
      const label = $("#iname", s).value.trim();
      busy($("#imake", s), "Making link…");
      const { data: code, error } = await sb.rpc("make_invite", { p_role: role, p_label: label || null });
      if (error) { unbusy($("#imake", s), "Make link"); return toast(error.message); }
      linkSheet(code, label);
      people();
    };
  });
}

function linkSheet(code, who, expires) {
  const url = `${location.origin}${location.pathname}?join=${code}`;
  openSheet(`<h1>Send this link</h1>
    <p class="sub">Text it to ${who ? esc(who) : "them"}. It works once and runs out ${expires ? day(expires) : "in 14 days"}.</p>
    <input class="t" id="lurl" value="${esc(url)}" readonly>
    <div class="stack" style="margin-top:10px">
      ${navigator.share ? `<button class="btn" id="lshare">Share</button>` : ""}
      <button class="btn ${navigator.share ? "alt" : ""}" id="lcopy">Copy link</button>
      <button class="btn alt" id="ldone">Done</button>
    </div>`, s => {
    $("#lurl", s).onfocus = e => e.target.select();
    $("#lshare", s)?.addEventListener("click", () =>
      navigator.share({ title: "Seed Theater", text: "Your link to the Seed Theater app", url }).catch(() => {}));
    $("#lcopy", s).onclick = async () => {
      let copied = false;
      try { await navigator.clipboard.writeText(url); copied = true; } catch {
        $("#lurl", s).select();
        try { copied = document.execCommand("copy"); } catch {}
      }
      toast(copied ? "Copied. Paste it into a text." : "Press and hold the link to copy it.");
    };
    $("#ldone", s).onclick = closeSheet;
  });
}

function personSheet(id) {
  const p = state.people.find(x => x.id === id);
  const self = id === state.me.id;
  openSheet(`<h1>${esc(p.name)}</h1>
    <p class="sub">${esc(p.email)}${p.active ? "" : " · access off"}</p>
    <label class="f" for="pname">Name</label>
    <div class="row"><input class="t grow" id="pname" value="${esc(p.name)}" maxlength="60"><button class="btn alt fit" id="psave">Save</button></div>
    ${p.active ? `
      <label class="f">Role</label>
      <div class="seg" id="prole">
        <button data-v="volunteer" class="${p.role === "volunteer" ? "on" : ""}">Volunteer</button>
        <button data-v="admin" class="${p.role === "admin" ? "on" : ""}">Admin</button>
      </div>
      <h2>Signed out or lost their phone?</h2>
      <p class="small muted">A new sign-in link lets ${self ? "you" : "them"} pick a new password. It also signs ${self ? "you" : "them"} out of any old phone.</p>
      <button class="btn" id="plink">New sign-in link</button>` : ""}
    ${self ? "" : p.active
      ? `<button class="btn clay" id="poff" style="margin-top:18px">Turn off access</button>`
      : `<button class="btn" id="pon" style="margin-top:18px">Turn access back on</button>`}`, s => {
    $("#psave", s).onclick = () => {
      const name = $("#pname", s).value.trim();
      if (!name) return toast("Type a name.");
      setPerson(p, { name }, "Name saved");
    };
    s.querySelectorAll("#prole button").forEach(b => b.onclick = () => {
      if (b.dataset.v !== p.role) setPerson(p, { role: b.dataset.v }, b.dataset.v === "admin" ? `${firstName(p.name)} is an admin now` : `${firstName(p.name)} is a volunteer now`);
    });
    $("#plink", s)?.addEventListener("click", async () => {
      const { data: code, error } = await sb.rpc("make_link", { p_person: p.id });
      if (error) return toast(error.message);
      linkSheet(code, p.name);
      people();
    });
    $("#poff", s)?.addEventListener("click", () => setPerson(p, { active: false }, `${firstName(p.name)}'s access is off`));
    $("#pon", s)?.addEventListener("click", () => setPerson(p, { active: true }, `${firstName(p.name)}'s access is back on`));
  });
}

async function setPerson(p, patch, done) {
  const { error } = await sb.from("people").update(patch).eq("id", p.id);
  if (error) return toast(error.message);
  toast(done);
  closeSheet();
  if (p.id === state.me.id) return boot();
  people();
}


// ── home screen install ─────────────────────────────────────────────────────

// Android offers a real install button. iPhones need the Share menu, and an
// iPhone home-screen app keeps its own storage, so it asks to sign in once.

let installEvent = null;
const WEEK = 7 * 864e5;
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const iPhone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function banner() {
  const el = $("#banner");
  const later = store.get("seed.install.later");
  if (!state.me || installed() || (later && Date.now() - later < WEEK) || !(installEvent || iPhone())) {
    el.innerHTML = "";
    return;
  }
  el.innerHTML = `<div class="card">
    <div class="nm">Put Seed on your home screen</div>
    <p class="small" style="margin:4px 0 10px">${installEvent
      ? "It opens like an app and keeps you signed in."
      : "Tap the Share button, then Add to Home Screen. Open Seed from there and sign in one more time. After that it keeps you signed in."}</p>
    <div class="row">
      ${installEvent ? `<button class="btn slim fit" id="bInstall">Install</button>` : ""}
      <button class="btn alt slim fit" id="bLater">Not now</button>
    </div>
  </div>`;
  $("#bInstall")?.addEventListener("click", async () => {
    const e = installEvent;
    installEvent = null;
    e.prompt();
    await e.userChoice?.catch(() => {});
    banner();
  });
  $("#bLater").onclick = () => { store.set("seed.install.later", Date.now()); banner(); };
}

window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; banner(); });
window.addEventListener("appinstalled", () => { installEvent = null; banner(); });


// ── start ───────────────────────────────────────────────────────────────────

window.addEventListener("hashchange", route);
$("#sheetBg").onclick = closeSheet;

// Turning a tablet or resizing a laptop window switches between the phone and
// laptop layouts.

matchMedia("(min-width: 900px)").addEventListener("change", () => {
  if (!state.me) return;
  if (location.hash === "#intake") drawIntake();
  if (location.hash === "#sort") drawSort();
  if (location.hash === "#dropoff" || state.me.role === "driver") drawDrop();
  if (location.hash === "#reports") drawReports();
  if (location.hash === "#store") drawStore();
});

// A session can end elsewhere, e.g. a new sign-in link on another phone.
// Supabase asks that the callback not call it back directly, hence the timeout.

sb?.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT" && state.me) { store.del("seed.me"); setTimeout(boot, 0); }
});

if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});

boot();
