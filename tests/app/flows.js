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

    // ── intake ──

    const typeIn = async (sel, v, ev = "input") => { const el = $(sel); el.value = v; el.dispatchEvent(new Event(ev)); await tick(); };
    const enter = async sel => { $(sel).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); await tick(150); };
    const kept = () => store.get(`seed.intake.${FAKE.ADMIN}`);
    const toastText = () => $("#toast").textContent;
    const ago = n => { const d = new Date(todayIso() + "T12:00"); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

    location.hash = "";
    await until(() => /still needs sorting/.test(view()));
    ok(!$("#tabs").hidden && /Intake/.test($("#tabs").textContent) && /People/.test($("#tabs").textContent), "staff get tabs, admins with People");
    ok(/≈113 lb of food that came in still needs sorting/.test(view()) && $("#tabs .nb").textContent === "2", "home and the Intake tab show food waiting to sort");

    location.hash = "#intake";
    await until(() => /Who's it from/.test(view()));
    const recent = [...document.querySelectorAll("#donorHits [data-pick]")].map(b => b.textContent);
    ok(recent.join() === "Mark,Northside Market,Hill City Bakery", "recent donors show first, newest first, archived ones left out");
    ok($("#startIntake").disabled, "Start waits for a donor");
    await typeIn("#donorQ", "east");
    ok(/Eastgate Church/.test($("#donorHits").textContent) && /archived/.test($("#donorHits").textContent), "typing finds archived donors too, marked archived");
    await typeIn("#donorQ", "Dollar Depot");
    ok(/Add “Dollar Depot” as a new donor/.test($("#donorHits").textContent), "a name nobody has offers a new donor");
    await click("[data-newdonor]");
    ok(/New donor/.test(sheet()) && $("#dOrg").value === "Dollar Depot", "the new donor sheet starts with what was typed");
    $("#dOrg").value = " ";
    await click("#saveDonor");
    ok(/business or nonprofit name/.test(toastText()) && !last(c => c.table === "donors" && c.insert), "a new donor needs the business name");
    $("#dOrg").value = " Dollar Depot ";
    await click('#kindChips [data-v="Grocery store"]');
    $("#dContact").value = "Sam Ortiz ";
    await click("#saveDonor");
    await until(() => !sheet());
    const dIns = last(c => c.table === "donors" && c.insert)?.insert;
    ok(dIns?.org === "Dollar Depot" && dIns.kind === "Grocery store" && dIns.contact === "Sam Ortiz" && dIns.address === null, "saving a donor sends the record trimmed, blanks left empty");
    const dd = FAKE.donors.find(d => d.org === "Dollar Depot")?.id;
    ok($("#donorQ").value === "Dollar Depot" && !$("#startIntake").disabled, "the new donor is picked");
    ok($("#intakeDate").value === todayIso() && $("#intakeDate").max === todayIso(), "the date starts today and can't go past it");

    await click("#startIntake");
    ok(/Dollar Depot/.test($("#changeDonor")?.textContent) && kept()?.donor === dd, "Start opens the intake, kept on the phone");
    ok(/Common items/.test(view()) && !/Usual from/.test(view()), "a new donor gets common items, not usual ones");

    await click("[data-addline]");
    ok(/Add a line/.test(sheet()) && $("#howSeg .on").dataset.v === "weigh", "＋ No barcode opens a line, weighed by default");
    await typeIn("#itm", "cabbage");
    await typeIn("#itm", "cabbage", "change");
    ok($("#catChips .on")?.dataset.v === "produce" && $("#itm").value === "Cabbage", "a known item fills in its name and kind");
    ok($("#addLine").disabled, "Add waits for a weight");
    await typeIn("#lbIn", "40.5");
    ok($("#addLine").textContent.trim() === "Add 40.5 lb" && !$("#addLine").disabled, "the button shows the pounds");
    await click("#addLine");
    ok(!sheet() && /40\.5 lb cabbage/.test(view()) && /Produce · weighed/.test(view()), "a weighed line lands in the list");

    await click("[data-addline]");
    await click('#howSeg [data-v="count"]');
    await typeIn("#itm", "Dog food");
    await typeIn("#itm", "Dog food", "change");
    await click('#catChips [data-v="other"]');
    await typeIn("#qty", "3", "change");
    await typeIn("#perIn", "15");
    ok($("#addLine").disabled, "Other needs its kind typed");
    await typeIn("#otherIn", "pet food");
    ok(!$("#addLine").disabled && /≈45 lb/.test($("#addLine").textContent), "a counted line is count × weight");
    await click("#addLine");
    ok(/pet food · counted · 15 lb each · ≈45 lb/.test(view()), "and lands with its typed kind");

    await click('[data-usual="Bagels"]');
    ok($("#itm").value === "Bagels" && $("#catChips .on")?.dataset.v === "bakery", "a common item chip fills in the line");
    await click('#howSeg [data-v="count"]');
    ok($("#unitSel").value === "pkg" && $("#perIn").value === "1.25", "with its usual container and weight");
    await typeIn("#qty", "20", "change");
    await click("#addLine");

    await click("[data-scan]");
    ok(/Scan barcodes/.test(sheet()) && document.activeElement === $("#upcIn"), "Scan barcodes opens with the barcode box ready");
    await typeIn("#scanQty", "12");
    $("#upcIn").value = "0757528007544";
    await enter("#upcIn");
    ok(/Added 12 × Takis Fuego/.test(sheet()) && /12 packs takis/.test(view()), "a known barcode adds the count right away");
    ok($("#scanQty").value === "1" && document.activeElement === $("#upcIn"), "the count resets and the box is ready for the next scan");
    $("#upcIn").value = "0041220576463";
    await enter("#upcIn");
    await until(() => /Open Food Facts says/.test(sheet()));
    ok(/New barcode 0041220576463/.test(sheet()) && $("#itm").value === "Creamy peanut butter" && $("#perIn").value === "1",
      "a new barcode asks once, filled in from Open Food Facts");
    ok($("#saveUpc").disabled, "it still needs a kind");
    await click('#catChips [data-v="grocery"]');
    await click("#saveUpc");
    await until(() => /Added 1 × Store Brand/.test(sheet()));
    const pIns = last(c => c.table === "products" && c.insert)?.insert;
    ok(pIns?.upc === "0041220576463" && pIns.kind === "grocery" && pIns.lb_per === 1 && pIns.unit === "each", "Save remembers the barcode");
    ok(/1 creamy peanut butter/.test(view()), "and adds it");
    $("#upcIn").value = "12ab";
    await enter("#upcIn");
    ok(/doesn't look right/.test(toastText()), "a barcode with too few digits is caught");
    closeSheet();

    await click('[data-del="1"]');
    ok(!/dog food/.test(view()) && kept().lines.length === 4, "× takes a line off");

    draft = null;
    await boot();
    await until(() => /cabbage/.test(view()));
    ok(/40\.5 lb cabbage/.test(view()) && /Dollar Depot/.test(view()), "a closed app comes back to the intake in progress");

    await click("#changeDonor");
    ok(/Change who or when/.test(view()) && $("#donorQ").value === "Dollar Depot", "the donor and date can change mid-intake");
    await typeIn("#intakeDate", ago(3), "change");
    await click("#startIntake");
    ok($("#changeDonor") && kept().date === ago(3) && kept().lines.length === 4, "Back to the items keeps the lines, with the new date");

    await click("#cancelIntake");
    ok(/Throw out this intake/.test(sheet()) && /4 lines/.test(sheet()), "Cancel asks before throwing lines out");
    await click("#keepGoing");
    ok(/cabbage/.test(view()) && kept(), "Keep logging keeps them");

    FAKE.offline = true;
    await click("#finishIntake");
    ok(/kept on this phone/.test(toastText()) && kept()?.lines.length === 4 && !$("#finishIntake").disabled, "no signal keeps the intake to try again");
    FAKE.offline = false;
    await click("#finishIntake");
    await until(() => /Sort it/.test(view()));
    const si = last(c => c.rpc === "save_intake")?.args;
    ok(si?.p_donor === dd && si.p_date === ago(3) && si.p_lines.length === 4, "Finish saves the intake with its donor and date");
    const sent = Object.fromEntries(si.p_lines.map(l => [l.item, l]));
    ok(sent.Cabbage.how === "weigh" && sent.Cabbage.unit === "lb" && sent.Cabbage.lb_per === 1 && sent.Cabbage.qty === 40.5, "a weighed line goes in pounds");
    ok(sent.Bagels.how === "count" && sent.Bagels.unit === "pkg" && sent.Bagels.qty === 20 && sent.Bagels.lb_per === 1.25, "a counted line goes as count and weight");
    ok(sent.Takis.how === "scan" && sent.Takis.upc === "0757528007544" && sent.Takis.qty === 12, "a scanned line keeps its barcode");
    ok(!kept() && /Now sort it/.test(toastText()), "a saved intake leaves the phone");

    // ── sort ──

    await until(() => $("#tabs .nb").textContent === "6");
    ok($("#tabs .nb").textContent === "6" && /To sort6/.test($("#toSort").textContent), "the new lines wait to sort, and the counts say so");
    const lineId = item => FAKE.lines.find(l => l.item === item && l.how !== "sheet").id;
    await click(`[data-sort="${lineId("Cabbage")}"]`);
    ok(/Cabbage/.test(sheet()) && /40\.5 lb left/.test(sheet()), "a line opens to sort");
    ok($("#spotSel").value === FAKE.S.f2, "produce starts at the store spot for produce");
    await typeIn("#partIn", "25");
    await click("#putBtn");
    await until(() => /15\.5 lb left/.test(sheet()));
    const sp = last(c => c.rpc === "sort_part")?.args;
    ok(sp?.p_line === lineId("Cabbage") && sp.p_to === "spot" && sp.p_to_id === FAKE.S.f2 && sp.p_amt === 25, "Put it there sorts that part to the spot");
    ok(/Store fridge 2/.test(sheet()), "the sheet lists the part");

    await click('#destSeg [data-v="box"]');
    await until(() => $("#frSel"));
    const opts = [...$("#frSel").options].map(o => o.textContent);
    ok(/^Eastlake Fridge · 2 East St · empty/.test(opts[0]) && !opts.some(o => /Riverside/.test(o)), "fridges list emptiest first, without boxes out for delivery");
    ok(/Old Town Fridge · 5 Old Rd · not checked lately/.test(opts[1]), "an old map status counts as not checked lately");
    ok(last(c => c.map)?.headers.apikey === "map-key", "the fridge list is read with the map's public key");
    await click("#restBtn");
    ok($("#partIn").value === "15.5", "All the rest fills in what's left");
    await click("#putBtn");
    await until(() => /All sorted/.test(sheet()));
    const sb2 = last(c => c.rpc === "sort_part")?.args;
    ok(sb2?.p_to === "box" && sb2.p_to_id === FAKE.M.east && sb2.p_name === "Eastlake Fridge" && sb2.p_addr === "2 East St", "a box part carries the fridge's name and address");
    ok(/Eastlake Fridge box/.test(sheet()) && /Store fridge 2/.test(sheet()) && $("#sNext"), "an all-sorted line lists every part and offers the next line");

    await click(document.querySelector("[data-undo]"));
    await until(() => /25 lb left/.test(sheet()));
    ok(last(c => c.rpc === "undo_part") && !/Store fridge 2/.test(sheet()), "× takes a part back and the line opens up again");
    await click('#destSeg [data-v="compost"]');
    await typeIn("#partIn", "26");
    ok(!$("#putBtn").disabled, "a weighed part can read a little over what's left");
    await click("#putBtn");
    await until(() => /All sorted/.test(sheet()));
    const sc = last(c => c.rpc === "sort_part")?.args;
    ok(sc?.p_to === "compost" && sc.p_to_id === null, "compost needs no place");
    closeSheet();
    await until(() => !document.querySelector(`[data-sort="${lineId("Cabbage")}"]`));
    ok(!document.querySelector(`[data-sort="${lineId("Cabbage")}"]`), "a sorted line leaves the list");

    await click(`[data-sort="${lineId("Bagels")}"]`);
    ok($("#spotSel").value === FAKE.S.bread, "bread starts at the bread rack");
    await typeIn("#partIn", "21");
    ok($("#putBtn").disabled, "a count can't go past what came in");
    await typeIn("#spotSel", "new", "change");
    ok($("#newSpot") && $("#putBtn").disabled, "＋ New spot asks for a name");
    await typeIn("#newSpot", "Back table");
    await typeIn("#partIn", "20");
    await click("#putBtn");
    await until(() => /All sorted/.test(sheet()));
    const ns = FAKE.spots.find(s => s.name === "Back table");
    ok(ns?.kinds.join() === "bakery" && last(c => c.rpc === "sort_part")?.args.p_to_id === ns.id, "a new spot is made for that kind of food, and the part goes there");

    FAKE.rpcError = "That box is out for delivery.";
    await click("#sNext");
    await typeIn("#partIn", "1");
    await click("#putBtn");
    ok(/out for delivery/.test(toastText()) && !/All sorted/.test(sheet()), "a refusal from the database shows as a message");
    closeSheet();

    // ── laptop ──

    const phoneWide = wide;
    wide = () => true;
    location.hash = "#intake";
    await until(() => /Who's it from/.test(view()));
    ok($(".desk-head") && /add the food on this page/.test(view()), "a laptop gets the one-page intake");
    await click(`#donorHits [data-pick="${FAKE.D.hill}"]`);
    ok($("#lineForm #itm") && /Usual from Hill City Bakery/.test(view()) && document.activeElement === $("#itm"), "picking a donor opens the line band, ready to type");
    await typeIn("#itm", "Bagels", "change");
    await typeIn("#lbIn", "12");
    await enter("#lbIn");
    ok(/Bagels/.test($("table.tbl")?.textContent) && document.activeElement === $("#itm") && !$("#itm").value, "Enter adds the line to the table and starts a fresh one");
    await click("#cancelIntake");
    await click("#throwOut");
    ok(!kept() && /add the food on this page/.test(view()), "Throw it out clears the intake");
    wide = phoneWide;

    // ── drivers ──

    await out();
    await signInAs("andre@example.com", "drivepass");
    ok($("#tabs").hidden && /a driver/.test(view()) && !/New intake/.test(view()), "a driver gets no tabs and no intake");
    location.hash = "#intake";
    await tick(150);
    ok(/Hi, Andre/.test(view()), "a driver sent to #intake stays home");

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
