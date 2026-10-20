// Drives the real app.js against tests/app/stub.js and writes PASS/FAIL lines
// into <pre id="testout"> for tests/run.sh to read.

(async () => {
  const lines = [];
  const ok = (cond, msg) => lines.push(`${cond ? "PASS" : "FAIL"}  ${msg}`);
  const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
  const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await tick(20); } return false; };
  const view = () => $("#view").textContent;
  const sheet = () => $("#sheet").classList.contains("show") ? $("#sheetBody").textContent : "";
  const bannerText = () => $("#banner").innerText;
  const go = async url => { history.replaceState(null, "", url); await boot(); await tick(); };
  const fill = (sel, v) => { $(sel).value = v; };
  const submit = async () => { $("#f").requestSubmit(); await tick(80); };
  const click = async el => { (typeof el === "string" ? $(el) : el).click(); await tick(80); };
  const last = pred => [...FAKE.calls].reverse().find(pred);
  const signInAs = async (email, pw) => {
    await go("/");
    fill("#em", email); fill("#pw", pw);
    await submit();
    await until(() => /^Hi, /m.test(view()));
  };
  const out = async () => { if (state.me) await signOut(); await tick(); };
  const fakeInstall = () => {
    const e = new Event("beforeinstallprompt");
    e.prompt = () => { FAKE.prompted = true; };
    e.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(e);
  };

  try {
    await until(() => view().length > 0);

    // ── signing in ──

    ok(/Sign in/.test(view()) && $("#meBtn").hidden, "nobody signed in lands on Sign in");
    fill("#em", "ann@example.com"); fill("#pw", "wrong-one");
    await submit();
    ok(/don't match/.test($("#err").innerText), "a wrong password says the email and password don't match");
    fill("#pw", "annpass12");
    await submit();
    await until(() => /Hi, Ann/.test(view()));
    ok(/Hi, Ann/.test(view()) && !/People/.test(view()), "a volunteer signs in to home, with no People card");
    ok(!$("#meBtn").hidden && $("#meBtn").textContent === "A", "the menu button shows their initial");

    await go("/#people");
    ok(/Hi, Ann/.test(view()), "a volunteer sent to #people stays on home");
    await click("#meBtn");
    ok(/Sign out/.test(sheet()) && !/People/.test(sheet()), "a volunteer's menu has no People");
    await click("#mOut");
    ok(/Sign in/.test(view()) && FAKE.session === null, "Sign out returns to Sign in");
    ok(last(c => c.signOut)?.signOut?.scope === "local", "sign out only signs out this phone");

    // ── a new person's link ──

    await go(`/?join=${FAKE.NEW}`);
    ok(/Welcome to Seed Theater/.test(view()) && /a volunteer/.test(view()), "a new link welcomes them and says their role");
    await submit();
    ok(/Type your name/.test($("#err").innerText), "a name is required");
    fill("#nm", "  Cal Moss "); fill("#em", "nope");
    await submit();
    ok(/doesn't look right/.test($("#err").innerText), "a bad email is caught on the phone");
    fill("#em", " Cal@Example.com "); fill("#pw", "short");
    await submit();
    ok(/8 characters/.test($("#err").innerText) && !last(c => c.claim), "a short password is caught before anything is sent");

    FAKE.claim = { status: 409, body: { error: "That email already has an account here. Ask an admin for a new sign-in link instead." } };
    fill("#pw", "calpass123");
    await submit();
    ok(/already has an account/.test($("#err").innerText) && !$("#go").disabled, "the server's refusal shows and the button works again");

    FAKE.offline = true;
    await submit();
    ok(/Can't reach Seed/.test($("#err").innerText), "no signal says so");
    FAKE.offline = false;

    await submit();
    await until(() => /Hi, Cal/.test(view()));
    const claim = last(c => c.claim);
    ok(/Hi, Cal/.test(view()), "joining signs them straight in");
    ok(claim.claim.name === "Cal Moss" && claim.claim.email === "Cal@Example.com" && claim.claim.code === FAKE.NEW, "the claim sends the code, trimmed name and email");
    ok(claim.headers.apikey === "anon-key", "the claim carries the public key for Supabase's gateway");
    ok(!location.search.includes("join"), "the code leaves the address bar after joining");
    await out();

    await go(`/?join=${FAKE.USED}`);
    ok(/doesn't work anymore/.test(view()), "a used link says it doesn't work anymore");
    await click("#have");
    ok(/Sign in/.test(view()) && !location.search.includes("join"), "from there they can sign in instead");

    // ── a new link for someone who exists ──

    await go(`/?join=${FAKE.RELINK}`);
    ok(/Hi, Ann/.test(view()) && $("#em").value === "ann@example.com" && $("#em").readOnly, "a new sign-in link greets them and shows their email");
    fill("#pw", "newpass99");
    await submit();
    await until(() => /Hi, Ann/.test(view()) && !$("#meBtn").hidden);
    const re = last(c => c.claim).claim;
    ok(!("name" in re) && !("email" in re), "a new link sends only the code and password");
    ok(FAKE.users.find(u => u.id === FAKE.VOL).password === "newpass99" && !$("#meBtn").hidden, "they're signed in with the new password");

    // ── no signal ──

    FAKE.offline = true;
    await boot();
    await tick();
    ok(/Hi, Ann/.test(view()), "with no signal the app still opens for someone signed in before");
    localStorage.removeItem("seed.me");
    await boot();
    await tick();
    ok(/Can't reach Seed/.test(view()), "with no signal and nothing saved it says so");
    FAKE.offline = false;

    // ── access turned off ──

    FAKE.people.find(p => p.id === FAKE.VOL).active = false;
    await boot();
    await tick();
    ok(/Your access is off/.test(view()), "a turned-off person sees their access is off");
    FAKE.people.find(p => p.id === FAKE.VOL).active = true;
    await click("#out");

    // ── admin: people ──

    await signInAs("eliz@example.com", "adminpass");
    ok(/People/.test(view()), "an admin's home links to People");
    location.hash = "#people";
    await until(() => /Crew/.test(view()));
    ok(/Crew/.test(view()) && /Elizabeth Ward/.test(view()), "People lists the crew");
    ok(window.PWNED === undefined && view().includes('<img src=x'), "names show as text, never as page code");
    ok(/Bo/.test(view()) && /Volunteer · runs out/.test(view()), "links not used yet show with role and end date");

    await click("#invite");
    ok(/Invite someone/.test(sheet()), "Invite someone opens the invite sheet");
    fill("#iname", " Dee ");
    await click("#irole button[data-v=admin]");
    ok(/invite people and turn access/.test($("#ihelp").innerText), "picking Admin explains what admins can do");
    await click("#imake");
    await until(() => /Send this link/.test(sheet()));
    const mi = last(c => c.rpc === "make_invite");
    ok(mi.args.p_role === "admin" && mi.args.p_label === "Dee", "the link is made with the role and trimmed name");
    ok($("#lurl").value === `${location.origin}/?join=${"c".repeat(64)}`, "the link is this app's address with the code");
    ok(/Text it to Dee/.test(sheet()) && /works once/.test(sheet()), "the sheet says who it's for and that it works once");
    await click("#lcopy");
    ok(FAKE.clipboard === $("#lurl").value && /Copied/.test($("#toast").innerText), "Copy link copies it");
    await click("#ldone");
    ok(!sheet(), "Done closes the sheet");

    const annRow = () => $(`[data-person="${FAKE.VOL}"]`);
    await click(annRow());
    ok(/Ann Bell/.test(sheet()) && $("#plink") && $("#poff"), "a person's sheet offers a new link and turning access off");
    await click("#plink");
    await until(() => /Send this link/.test(sheet()));
    ok(last(c => c.rpc === "make_link")?.args.p_person === FAKE.VOL && /Text it to Ann Bell/.test(sheet()), "New sign-in link makes one for that person");
    await click("#ldone");
    await until(() => /New sign-in link for Ann Bell/.test(view()));
    ok(/New sign-in link for Ann Bell/.test(view()), "their new link shows in Links not used yet");

    await click(annRow());
    await click("#prole button[data-v=admin]");
    const up = last(c => c.update);
    ok(up?.update.role === "admin" && up.where.id === FAKE.VOL, "changing role updates that person");
    ok(/Ann is an admin now/.test($("#toast").innerText), "and says so");

    await until(() => annRow());
    await click(annRow());
    await click("#poff");
    ok(last(c => c.update)?.update.active === false, "Turn off access turns it off");
    await until(() => annRow() && /Off/.test(annRow().innerText));
    ok(/Off/.test(annRow().innerText), "the crew list marks them Off");
    await click(annRow());
    ok(!$("#plink") && $("#pon"), "a turned-off person gets only Turn access back on");
    await click("#pon");
    await until(() => annRow() && !/Off/.test(annRow().innerText));

    await click(`[data-person="${FAKE.ADMIN}"]`);
    ok(!$("#poff"), "an admin can't turn off their own access from the app");
    FAKE.updateError = "Seed needs at least one admin.";
    await click("#prole button[data-v=volunteer]");
    ok(/at least one admin/.test($("#toast").innerText), "the last-admin rule shows as a message");
    closeSheet();

    await click(`[data-cancel="${"b".repeat(64)}"]`);
    await until(() => !/\bBo\b/.test(view()));
    ok(last(c => c.rpc === "cancel_invite")?.args.p_code === "b".repeat(64) && !/\bBo\b/.test(view()), "× cancels a link");

    // ── home screen install ──

    fakeInstall();
    await tick();
    ok(/home screen/.test(bannerText()) && $("#bInstall"), "Android gets an Install button once signed in");
    await click("#bInstall");
    ok(FAKE.prompted && !bannerText(), "Install opens the phone's prompt and the banner goes away");

    fakeInstall();
    await tick();
    await click("#bLater");
    fakeInstall();
    await tick();
    ok(!bannerText(), "Not now hides the banner for a week");

    localStorage.removeItem("seed.install.later");
    installEvent = null;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", configurable: true });
    banner();
    ok(/Add to Home Screen/.test(bannerText()) && /sign in one more time/.test(bannerText()) && !$("#bInstall"), "iPhones get Share-menu steps and a heads-up to sign in once more");

    FAKE.signedOutElsewhere();
    await until(() => /Sign in/.test(view()));
    ok(/Sign in/.test(view()) && !bannerText(), "a session ended elsewhere returns to Sign in, with no banner");
  } catch (e) {
    ok(false, `crashed: ${e.message}`);
  }

  const pre = document.createElement("pre");
  pre.id = "testout";
  pre.textContent = lines.join("\n");
  document.body.append(pre);
})();
