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
  const rowsOfIn = () => SHEETS.find(sh => sh.id === "in").rows();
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
    await click("[data-newdonor]");
    ok(/New donor/.test(sheet()) && $("#dAddress") && $("#dContact") && $("#dReach"), "＋ New donor shows before anything is typed, with address and contact");
    closeSheet();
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
    ok(/Grocery store · Sam Ortiz/.test($("#changeDonor").textContent), "the donor's details stay on the screen");
    ok(/Common items/.test(view()) && !/Usual from/.test(view()), "a new donor gets common items, not usual ones");

    await click("[data-addline]");
    ok(/Add a line/.test(sheet()) && $("#howSeg .on").dataset.v === "count", "＋ One item opens a line, counted by default");
    await click('#howSeg [data-v="weigh"]');
    await typeIn("#itm", "cabbage");
    await typeIn("#itm", "cabbage", "change");
    ok($("#catChips .on")?.dataset.v === "produce" && $("#itm").value === "Cabbage", "a known item fills in its name and kind");
    ok($("#addLine").disabled, "Add waits for a weight");
    await typeIn("#lbIn", "40.5");
    ok($("#addLine").textContent.trim() === "Add 40.5 lb" && !$("#addLine").disabled, "the button shows the pounds");
    await click("#addLine");
    ok(!sheet() && /40\.5 lb cabbage/.test(view()) && /Produce · weighed/.test(view()), "a weighed line lands in the list");

    await click("[data-addline]");
    ok($("#howSeg .on").dataset.v === "weigh", "the next line opens the way the last one was measured");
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
    ok(!$("#itm") && /Bread & baked goods · 1\.25 lb each/.test(sheet()) && $("#qty") && $("#addLine"), "a common item asks only how many");
    await click("#editLine");
    ok($("#itm").value === "Bagels" && $("#catChips .on")?.dataset.v === "bakery", "a common item chip fills in the line");
    await click('#howSeg [data-v="count"]');
    ok($("#unitSel").value === "pkg" && $("#perIn").value === "1.25", "with its usual container and weight");
    await typeIn("#qty", "20", "change");
    await click("#addLine");

    let seen = null;
    const realCamera = camera;
    camera = (box, on) => { seen = on; };
    const typeUpc = async v => { $("#upcIn").value = v; await enter("#upcIn"); };
    await click("[data-scan]");
    ok(/Scan barcodes/.test(sheet()) && seen && document.activeElement === $("#upcIn") && $("#upcIn").inputMode === "none",
      "Scan barcodes starts the camera, ready for a Bluetooth scanner too, with the keyboard down");
    await seen("0757528007544");
    ok(/Takis/.test(sheet()) && /Grocery food · 0\.62 lb each/.test(sheet()) && document.activeElement === $("#qty"), "a known barcode fills everything in and asks how many");
    await typeIn("#qty", "12");
    await click("#addLine");
    ok(/Added 12 packs takis/.test(sheet()) && /12 packs takis/.test(view()) && $("#upcIn"), "adding it goes straight back to scanning");
    await typeUpc("041220576463");
    await until(() => /The label says/.test(sheet()));
    ok(/New barcode 0041220576463/.test(sheet()) && $("#itm").value === "Creamy peanut butter" && $("#perIn").value === "1",
      "a new barcode asks once, filled in from Open Food Facts");
    ok($("#addLine").disabled, "it still needs a kind");
    await click('#catChips [data-v="grocery"]');
    await click("#addLine");
    await until(() => /Added 1 pack creamy/.test(sheet()));
    const pIns = last(c => c.table === "products" && c.insert)?.insert;
    ok(pIns?.upc === "0041220576463" && pIns.kind === "grocery" && pIns.lb_per === 1 && pIns.unit === "pkg", "adding it remembers the barcode");
    await typeUpc("0041220576463");
    await click("#fixUpc");
    await typeIn("#packIn2", "2");
    await click("#scanAgain");
    ok($("#upcIn") && FAKE.products.at(-1).per_pack === null, "backing out of a fix changes nothing");
    await typeUpc("12ab");
    ok(/doesn't look right/.test(toastText()), "a barcode with too few digits is caught");
    ok(cleanUpc("04252614", "upc_e") === "0042100005264" && goodUpc("0042100005264") && !goodUpc("0042100005265") && cleanUpc("042100005264") === "0042100005264",
      "short, 12-digit, and 13-digit barcodes come out as one number, and a misread fails its check digit");
    camera = realCamera;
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

    // ── weight units ──

    const lbs = (u, a, b = "") => toLb({ u, a, b }, 4);
    ok(lbs("lb", "2.5") === 2.5 && lbs("oz", "20") === 1.25 && lbs("lboz", "1", "4") === 1.25 && lbs("lboz", "", "8") === 0.5
      && lbs("g", "454") === 1.0009 && lbs("kg", "1") === 2.2046, "every weight unit turns into pounds");
    ok(Number.isNaN(lbs("oz", "x")) && newW(1.25, "oz").a === "20" && newW(1.25, "lboz").b === "4" && newW(0.0625).a === "0.0625" && newW(1.9999, "lboz").a === "2",
      "and back, without losing a light one");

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

    // ── learning items ──

    location.hash = "#intake";
    await until(() => /Who's it from/.test(view()));
    await click(`#donorHits [data-pick="${FAKE.D.hill}"]`);
    await click("#startIntake");
    const pill = (item, text = "") => [...document.querySelectorAll("#view [data-usual]")].find(x => x.dataset.usual === item && x.textContent.includes(text));
    await click("[data-addline]");
    await click('#howSeg [data-v="count"]');
    await typeIn("#itm", "Dinner rolls");
    await click('#catChips [data-v="bakery"]');
    await typeIn("#unitSel", "pkg", "change");
    await typeIn("#qty", "8");
    await typeIn("#packIn2", "24");
    ok(!$("#addLine").disabled && $("#addLine").textContent.trim() === "Add 8 packs", "a counted line needs no weight");
    await click("#addLine");
    ok(/24 per pack, 192 in all · no weight yet/.test(view()) && /24 per pack/.test(pill("Dinner rolls")?.textContent), "an item is a pill as soon as it's added, showing its details");
    await click(pill("Dinner rolls"));
    ok(/24 per pack/.test(sheet()) && document.activeElement === $("#qty") && !$("#catChips"), "tapping it waits on how many and nothing else");
    await click("#editLine");
    ok($("#itm").value === "Dinner rolls" && $("#catChips .on").dataset.v === "bakery" && $("#unitSel").value === "pkg" && $("#packIn2").value === "24"
      && $("#howSeg .on").dataset.v === "count" && !$("#itmHits").children.length, "with every detail filled in, there to change");
    await typeIn("#packIn2", "12");
    await typeIn("#perInU", "oz", "change");
    await typeIn("#perIn", "20");
    await click("#addLine");
    ok(pill("Dinner rolls", "24 per pack") && /1\.25 lb/.test(pill("Dinner rolls", "12 per pack").textContent), "another pack size gets its own pill, with its weight");

    await click("[data-addline]");
    await typeIn("#itm", "apl");
    ok(!$("#itmHits").children.length, "nothing learned matches a typo");
    await typeIn("#itm", "app");
    ok($("#itmHits").textContent.includes("Apples"), "typing shows learned items");
    await click("#itmHits [data-usual=Apples]");
    ok($("#howSeg .on").dataset.v === "weigh" && document.activeElement === $("#lbIn"), "food that comes in by weight opens on the scale");
    await click('#howSeg [data-v="count"]');
    await typeIn("#itm", "Popcorn");
    await click('#catChips [data-v="grocery"]');
    await typeIn("#unitSel", "+", "change");
    ok($("#addLine").disabled, "Other asks what the container is called");
    await typeIn("#unitNew", "ounces", "change");
    ok(/Use Weigh/.test(toastText()) && !$("#unitNew").value, "a weight isn't a container");
    await typeIn("#unitNew", "<i>sleeve");
    await typeIn("#qty", "3");
    await typeIn("#perInU", "lboz", "change");
    await typeIn("#perIn", "1");
    await typeIn("#perInOz", "8");
    ok(/≈4\.5 lb/.test($("#addLine").textContent), "pounds and ounces add up");
    await click("#addLine");
    await click("#finishIntake");
    await until(() => /Sort it/.test(view()));
    const cl = last(c => c.rpc === "save_intake").args.p_lines;
    ok(cl[0].per_pack === 24 && cl[0].lb_per === null && cl[1].lb_per === 1.25 && cl[2].unit === "<i>sleeve" && cl[2].lb_per === 1.5, "counts save with no made-up weight, and ounces go in as pounds");
    ok(!$("#view i:not(.bar i):not(.i)") && /<i>sleeves/.test(view()), "a typed container shows as text, never as page code");

    location.hash = "#intake";
    await until(() => /Who's it from/.test(view()));
    await click(`#donorHits [data-pick="${FAKE.D.north}"]`);
    await click("#startIntake");
    ok(pill("Dinner rolls", "24 per pack") && pill("Popcorn"), "saved items stay learned, for every donor");
    await click("#cancelIntake");

    location.hash = "#sort";
    await until(() => $(`[data-sort="${lineId("Dinner rolls")}"]`));
    await click(`[data-sort="${lineId("Dinner rolls")}"]`);
    await typeIn("#partIn", "8");
    await click("#putBtn");
    await until(() => /All sorted/.test(sheet()));
    closeSheet();
    location.hash = `#spot-${ns.id}`;
    await until(() => /Dinner rolls/.test(view()) && $("#saveCount"));
    ok(/no weight yet/.test(view()) && !/NaN|null/.test(view()), "a shelf shows food with no weight yet");

    R = quickRange("all");
    location.hash = "#reports";
    await until(() => $("#addWeights"));
    ok(/1 line has no weight yet/.test(view()) && /packages in/.test(view()), "Reports counts packages and says what has no weight");
    const rr = rowsOfIn().find(r => r[5] === "Dinner rolls" && r[10] === 24);
    ok(rr[8] === 8 && rr[11] === 192 && rr[12] === "" && rr[13] === "no weight yet", "the spreadsheet leaves its pounds blank, not zero");
    await click("#addWeights");
    await typeIn("#uw0", "24");
    await click('[data-uw="0"]');
    await until(() => !/no weight yet/.test(view()));
    ok(FAKE.lines.find(l => l.per_pack === 24).lb_per === 1.5 && FAKE.events.filter(e => e.item === "Dinner rolls").every(e => e.lb_per === 1.5),
      "adding a weight fills in the line and where the food went");
    closeSheet();

    // Take these back out, so the counts below start where they did.

    const gone = FAKE.intakes[0].id;
    const ids = FAKE.lines.filter(l => l.intake_id === gone).map(l => l.id);
    FAKE.events = FAKE.events.filter(e => !ids.includes(e.line_id));
    FAKE.lines = FAKE.lines.filter(l => l.intake_id !== gone);
    FAKE.intakes = FAKE.intakes.filter(i => i.id !== gone);
    R = null;
    store.set("seed.how", "weigh");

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

    // ── fridges ──

    const cards = () => [...document.querySelectorAll("#view a.card")].map(a => a.textContent.replace(/\s+/g, " "));
    const qty = i => $(`[data-i="${i}"]`);
    const addPhoto = async () => {
      const cv = document.createElement("canvas");
      cv.width = 40; cv.height = 30;
      cv.getContext("2d").fillRect(0, 0, 40, 30);
      const png = Uint8Array.from(atob(cv.toDataURL("image/png").split(",")[1]), c => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([png], "inside.png", { type: "image/png" }));
      $("#photoIn").files = dt.files;
      $("#photoIn").dispatchEvent(new Event("change"));
      await until(() => $("#closeDrop") && !$("#closeDrop").disabled, 8000);
    };

    location.hash = "#fridges";
    await until(() => /Compost bin/.test(view()) && /Map:/.test(view()));
    ok(/Eastlake Fridge/.test(cards()[0]) && /Riverside Fridge/.test(cards()[1]), "boxes list the emptiest fridge first");
    ok(/Out for delivery/.test(cards()[1]) && /Ready/.test(cards().find(c => /Northside/.test(c))), "each box shows where it stands");
    ok(/15\.5 lb cabbage/.test(cards()[0]) && /Map: Empty · 2h ago/.test(cards()[0]), "a box shows what's in it and the fridge's map status");
    ok(/3 packs bagels/.test($(".card.bin").textContent) && /Last pickup .* 22 lb · Green Loop Compost/.test($(".card.bin").textContent), "the compost bin shows what's waiting and the last pickup");

    await click("#pickedUp");
    ok(/Compost picked up/.test(sheet()) && $("#cWho").value === "Green Loop Compost" && $("#cLb").value === "34.8", "Picked up starts with the estimate and last time's partner");
    await typeIn("#cLb", "31");
    await click("#cGo");
    await until(() => /Nothing waiting/.test(view()));
    const cp = last(c => c.rpc === "compost_pickup")?.args;
    ok(cp?.p_lb === 31 && cp.p_who === "Green Loop Compost", "closing out sends the weighed pounds and who took it");
    ok(/Last pickup .* 31 lb · Green Loop Compost/.test(view()) && $("#pickedUp").disabled, "the bin empties and shows the new pickup");

    location.hash = `#fridge-${FAKE.M.north}`;
    await until(() => $("#unready"));
    ok(/Ready/.test(view()) && !$("#markReady"), "a ready box offers Back to packing");
    await click("#unready");
    await until(() => $("#markReady"));
    ok(last(c => c.rpc === "set_box")?.args.p_state === "packing", "Back to packing sets it packing");
    ok(qty(0).value === "6" && qty(1).value === "4", "box amounts show in boxes you can type in");
    await typeIn('[data-i="0"]', "5");
    await click("#saveBox");
    await until(() => /Box saved/.test(toastText()));
    const sv = last(c => c.rpc === "save_count")?.args;
    ok(sv?.p_place === "box" && sv.p_id === FAKE.M.north && sv.p_counts.length === 1 && sv.p_counts[0].item === "Cabbage" && sv.p_counts[0].amt === 5,
      "Save box sends only what changed");
    await until(() => qty(0)?.value === "5");
    await click("#saveBox");
    ok(/Nothing changed/.test(toastText()), "saving with nothing changed says so");

    await click('[data-move="1"]');
    ok(/Move sourdough loaves/.test(sheet()) && /4 loaves in this box/.test(sheet()), "Move opens on that item");
    await click('#destSeg [data-v="box"]');
    await until(() => $("#frSel"));
    ok(![...$("#frSel").options].some(o => /Northside|Riverside/.test(o.textContent)), "another fridge leaves out this one and boxes out for delivery");
    await typeIn("#partIn", "5");
    ok($("#moveBtn").disabled, "a move can't take more than the box has");
    await typeIn("#partIn", "2");
    await click("#moveBtn");
    await until(() => !sheet());
    const mv = last(c => c.rpc === "move_food")?.args;
    ok(mv?.p_from === "box" && mv.p_from_id === FAKE.M.north && mv.p_item === "Sourdough loaves" && mv.p_to === "box" && mv.p_to_id === FAKE.M.east && mv.p_amt === 2,
      "Move it sends that much to the other fridge's box");
    await until(() => qty(1)?.value === "2");
    ok(qty(1)?.value === "2", "and the box shows what's left");

    await click("#addFrom");
    ok(/Add from the store/.test(sheet()) && /Bread rack/.test(sheet()), "Add from the store lists the shelves with food on them");
    await click([...document.querySelectorAll(`[data-pk^="${FAKE.S.bread}|"]`)].find(x => /Bagels/.test(x.textContent)));
    ok(/12 packs there/.test(sheet()), "picking an item shows how much is on the shelf");
    await click("#allBtn");
    await click("#pkPut");
    await until(() => /Add from the store/.test(sheet()));
    const af = last(c => c.rpc === "move_food")?.args;
    ok(af?.p_from === "spot" && af.p_from_id === FAKE.S.bread && af.p_to === "box" && af.p_to_id === FAKE.M.north && af.p_amt === 12,
      "Put in box moves it off the shelf into this box");
    await click("#pkDone");
    await until(() => /Bagels/.test(view()));
    await click("#markReady");
    await until(() => $("#unready"));
    ok(last(c => c.rpc === "set_box")?.args.p_state === "ready" && /Box ready for pickup/.test(toastText()), "Mark ready gets the box ready");

    location.hash = "#fridges";
    await until(() => /Compost bin/.test(view()));
    await click("#packBox");
    await until(() => /Who's it for/.test(sheet()));
    ok([...document.querySelectorAll("[data-packfor]")].map(x => x.dataset.packfor).join() === FAKE.M.old, "Pack a box lists only fridges without a box going");
    await click(`[data-packfor="${FAKE.M.old}"]`);
    await until(() => /Old Town Fridge/.test(view()));
    ok(/Nothing packed yet/.test(view()) && $("#markReady").disabled, "a new box starts empty and can't be marked ready");

    location.hash = `#fridge-${FAKE.M.river}`;
    await until(() => /Out with a driver/.test(view()));
    ok(!$("[data-i]") && !$("#addFrom"), "a box out for delivery can't change");

    // ── drop-off ──

    location.hash = "#dropoff";
    await until(() => /Boxes going out/.test(view()));
    ok(/Riverside Fridge/.test(view()) && /Northside Fridge/.test(view()) && !/Eastlake/.test(view()), "Drop-off lists boxes ready or out, not ones still packing");
    await click("#takeBoxes");
    ok(/Take boxes/.test(sheet()) && $(`[data-take="${FAKE.M.north}"]`), "Take boxes lists the ready ones");
    await click(`[data-take="${FAKE.M.north}"]`);
    await until(() => /Taken/.test(sheet()));
    ok(last(c => c.rpc === "set_box")?.args.p_state === "out" && $(`[data-back="${FAKE.M.north}"]`), "Take it marks the box out, and staff can put it back");
    await click("#takeDone");
    await until(() => /You have it/.test(view()));
    ok(/Out with Andre/.test(view()) && document.querySelectorAll("[data-putback]").length === 2, "the list says who has each box, and staff can put back any of them");
    await click(`[data-putback="${FAKE.M.north}"]`);
    ok(/Only if the box is at Seed/.test(sheet()), "putting one back asks first");
    await click("#pbYes");
    await until(() => !sheet() && $("#takeBoxes"));
    ok(FAKE.boxes.find(b => b.fridge_id === FAKE.M.north).state === "ready" && !$(`[data-putback="${FAKE.M.north}"]`), "then it's Ready again");
    await click("#takeBoxes");
    await click(`[data-take="${FAKE.M.north}"]`);
    await until(() => /Taken/.test(sheet()));
    await click("#takeDone");
    await until(() => !$("#startDrop").disabled);
    await click("#startDrop");
    ok(/Where are you/.test(view()) && document.querySelectorAll("[data-at]").length === 2, "with two boxes out, they pick the stop");
    await click(`[data-at="${FAKE.M.north}"]`);
    ok(/What went in/.test(view()) && $("#closeDrop").disabled && /photo is required/.test(view()), "the stop lists the box and waits for a photo");
    ok([...document.querySelectorAll("[data-check]")].every(x => x.checked), "maintenance checks start checked");
    [...document.querySelectorAll("[data-skip]")].find(x => /sourdough/.test(x.dataset.skip)).click();
    await tick();
    ok(/stays in the box/.test(view()) && /≈27\.5 lb/.test(view()), "unchecked food stays in the box and leaves the total");
    $('[data-check="door"]').click();
    await typeIn("#dNote", "Door seal is torn");
    await click('#stSeg [data-v="low"]');
    await addPhoto();
    ok($(".photo.has"), "a photo shows and lets the drop close");

    FAKE.offline = true;
    await click("#closeDrop");
    ok(/Can't reach Seed/.test(toastText()) && /What went in/.test(view()) && !$("#closeDrop").disabled, "no signal keeps them on the stop to try again");
    FAKE.offline = false;
    await click("#closeDrop");
    await until(() => /Drop closed/.test(view()));
    const photoUp = last(c => c.upload);
    ok(photoUp?.bucket === "drops" && photoUp.upload.startsWith(FAKE.M.north + "/") && photoUp.type === "image/jpeg", "the photo goes to Seed's drops folder as a smaller jpeg");
    const cd = last(c => c.rpc === "close_drop")?.args;
    ok(cd?.p_fridge === FAKE.M.north && cd.p_status === "low" && cd.p_photo === photoUp.upload, "closing sends the stop, how full it is, and the photo");
    ok(cd.p_skip.length === 1 && cd.p_skip[0].item === "Sourdough loaves" && cd.p_checks.door === false && cd.p_checks.wiped === true && cd.p_note === "Door seal is torn",
      "and what didn't go in, the checks, and the note");
    ok(/Not sent to the fridge map/.test(view()) && /Seed Theater drop · 28 lb: bread & baked goods, produce/.test(view()),
      "the done screen says nothing went to the map, and shows what would have");
    ok(FAKE.calls.filter(c => c.map).every(c => c.method === "GET" && /\/rest\/v1\/(fridges|latest_reports)\?/.test(c.map)), "the app only ever reads the map");
    const dropped = FAKE.events.filter(e => e.drop_id === FAKE.drops[0].id).map(e => e.item).sort();
    ok(FAKE.boxes.find(b => b.fridge_id === FAKE.M.north).state === "packing" && dropped.join() === "Bagels,Cabbage",
      "the box goes back to packing, keeping the unchecked food");
    await click("#nextStop");
    ok(/What went in/.test(view()) && /Riverside Fridge/.test(view()), "Next stop goes straight to the one box still out");
    await click("#cancelDrop");
    ok(/Boxes going out/.test(view()), "Back returns to the list");

    // ── reports ──

    const saved = [];
    const realSave = saveFile;
    saveFile = (blob, name) => saved.push({ blob, name });
    const year = todayIso().slice(0, 4);
    location.hash = "#reports";
    await until(() => /Rescued so far/.test(view()));
    const fq = last(c => c.table === "food_in");
    ok($("#rangeChips .on")?.dataset.range === "year" && fq.where["on_date>="] === `${year}-01-01` && fq.where["on_date<="] === `${year}-12-31`,
      "Reports opens on this year");
    await click('[data-range="all"]');
    await until(() => /All time/.test(view()) && !/Loading/.test(view()));
    ok(!("on_date>=" in last(c => c.table === "food_in").where), "All time reads every date");

    const big = [...document.querySelectorAll(".rep-stats .big")].map(x => x.textContent);
    const allLb = FAKE.lines.reduce((a, l) => a + l.qty * l.lb_per, 0);
    ok(big[0] === fmt0(allLb) && big[2] === "9" && big[3] === "35" && big[4] === "34", "the totals add up: pounds in, households, composted, dropped");
    ok(big[1] === fmt0((allLb - 34.75) / 1.2), "meals count only what wasn't composted");
    ok(/Dollar Depot/.test(view()) && /Eastlake Fridge/.test(view()), "the charts and tables name donors and fridges");
    await click([...document.querySelectorAll("[data-log]")].find(x => /Dollar Depot/.test(x.textContent)));
    ok(/40\.5 lb cabbage/.test(sheet()) && /Produce · weighed/.test(sheet()), "an intake in the log opens to its lines");
    closeSheet();

    const rowsOf = id => SHEETS.find(sh => sh.id === id).rows();
    const fin2 = rowsOf("in");
    const cab = fin2.find(r => r[1] === "Dollar Depot" && r[5] === "Cabbage");
    ok(cab?.[0] === ago(3) && cab[2] === "Grocery store" && cab[4] === "Sam Ortiz" && cab[7] === "scale" && cab[8] === "" && cab[12] === 40.5 && cab[13] === "weighed",
      "Food in has the donor record and how each line was measured");
    ok(cab[14] === 0 && cab[15] === 15.5 && cab[16] === 26 && cab[17] === 0, "and where its pounds went");
    const beans = fin2.find(r => r[5] === "Canned beans");
    ok(beans?.[7] === "spreadsheet" && beans[14] === "" && beans[17] === "", "spreadsheet lines leave the sorting columns blank");
    const tk = fin2.find(r => r[1] === "Dollar Depot" && r[5] === "Takis");
    ok(tk?.[7] === "barcode" && tk[8] === 12 && tk[9] === "packs" && tk[13] === "from barcode", "scanned lines show the count, and the pounds come from the barcode");
    ok(rowsOf("moves").some(r => r[1] === "Cabbage" && r[3] === "Intake from Dollar Depot" && r[4] === "Eastlake Fridge box" && r[7] === 15.5 && r[8] === "Elizabeth Ward"),
      "Where it went names every move and who made it");
    const dr2 = rowsOf("drops");
    ok(dr2.some(r => r[2] === "Northside Fridge" && r[4] === "Bagels" && r[9] === "Elizabeth Ward" && r[11] === "Low") && dr2.some(r => r[2] === "Eastlake Fridge" && r[10] === "Partner org"),
      "Fridge drop-offs lists each item, who dropped it, and how full it was left");
    ok(!dr2.some(r => r[2] === "Northside Fridge" && r[4] === "Sourdough loaves"), "food that didn't go in isn't counted as dropped");
    const cs = rowsOf("compost");
    ok(cs.some(r => r[1] === "Into the bin" && r[2] === "Cabbage" && r[4] === 26 && r[5] === "Intake from Dollar Depot")
      && cs.some(r => r[1] === "Picked up" && r[4] === 31 && r[5] === "Green Loop Compost"), "Compost has food into the bin and the weighed pickups");
    ok(rowsOf("households").slice(1).map(r => r.join("|")).join() === `${FAKE.visits[0].on_date}|6|5|1,${FAKE.visits[1].on_date}|4|4|0`,
      "Households served is counts only");
    const tot = rowsOf("totals");
    ok(tot[0][0] === "Month" && Math.abs(tot.slice(1).reduce((a, r) => a + r[2], 0) - allLb) < 0.5, "Totals by month add up to the pounds in");

    await click("#export");
    ok(/Download spreadsheets/.test(sheet()) && /All time/.test(sheet()), "Download spreadsheets lists the sheets for the range");
    await click('[data-dl="in"]');
    ok(saved.at(-1)?.name === "seed-food-in-all-time.csv" && saved.at(-1).blob.type === "text/csv", "each sheet downloads as a CSV named for its range");
    await click('#byGroup [data-v="week"]');
    await click('[data-dl="totals"]');
    ok(saved.at(-1)?.name === "seed-totals-by-week-all-time.csv" && rowsOf("totals")[0][0] === "Week of", "Totals can go by week");
    await click('[data-dl="xlsx"]');
    ok(saved.at(-1)?.name === "seed-food-all-time.xlsx", "the Excel file downloads");
    const xb = xlsxBytes(SHEETS.map(sh => ({ name: sheetName(sh), rows: sh.rows() })));
    const xt = new TextDecoder().decode(xb);
    ok(xb[0] === 0x50 && xb[1] === 0x4b && (xt.match(/<sheet name=/g) || []).length === 7 && /Totals by week/.test(xt) && /Dollar Depot/.test(xt),
      "it holds all seven tabs");
    ok(csvCell("=1+1") === "'=1+1" && csvCell('a "b", c') === '"a ""b"", c"' && csvCell(-5) === "-5", "a CSV cell can't run as a formula, and keeps commas and quotes");
    closeSheet();

    PAGE = 3;
    await setRange(quickRange("all"));
    ok(rep.ledger.length === FAKE.events.length && rep.food.length === FAKE.lines.length && FAKE.calls.filter(c => c.table === "ledger" && c.range).length > 3,
      "rows come in pages, and none are lost");
    PAGE = 1000;
    $("#rFrom").value = ago(3);
    $("#rTo").value = ago(3);
    $("#rTo").dispatchEvent(new Event("change"));
    await until(() => rep.food.length && rep.food.every(r => r.on_date === ago(3)));
    ok(rep.food.length === 4 && $("#rangeChips .on") === null, "a From and To date read just those days");
    saveFile = realSave;

    // ── store ──

    location.hash = "#store";
    await until(() => /Our store/.test(view()) && /Store fridge 2/.test(view()));
    const spotCard = name => [...document.querySelectorAll("#view a.card")].find(a => a.textContent.includes(name));
    ok(/counted /.test(spotCard("Store fridge 2").textContent) && /not counted yet/.test(spotCard("Dry goods shelf").textContent), "each spot says when it was last counted");
    ok(spotCard("Dry goods shelf").querySelector(".lowdot") && /Canned beans/.test(spotCard("Dry goods shelf").textContent), "a gold dot marks food running low");

    location.hash = `#spot-${FAKE.S.f2}`;
    await until(() => /Save count/.test(view()));
    ok(/Produce · counted/.test(view()) && qty(0)?.value === "15" && qty(1)?.value === "14", "a spot lists what's there in boxes you can type in");
    await typeIn('[data-i="1"]', "10");
    await click("#saveCount");
    await until(() => /Count saved/.test(toastText()));
    const sc3 = last(c => c.rpc === "save_count")?.args;
    ok(sc3?.p_place === "spot" && sc3.p_counts.length === 1 && sc3.p_counts[0].item === "Cabbage" && sc3.p_counts[0].amt === 10, "a lower count saves");
    await until(() => /counted today/.test(view()));
    ok(/counted today/.test(view()), "and the spot shows it was counted today");
    await click("#saveCount");
    await until(() => /Nothing changed/.test(toastText()));
    ok(last(c => c.rpc === "save_count")?.args.p_counts.length === 0, "saving with nothing changed still marks the spot checked");

    await click('[data-move="0"]');
    ok(/Move apples/.test(sheet()) && /15 lb here/.test(sheet()) && /Another spot/.test(sheet()), "Move from a spot offers another spot, a fridge box, or compost");
    ok(![...$("#spotSel").options].some(o => o.value === FAKE.S.f2), "another spot leaves out this one");
    await click('#destSeg [data-v="compost"]');
    await typeIn("#partIn", "80");
    await typeIn("#partInU", "oz", "change");
    ok($("#partIn").value === "80", "a typed number keeps its digits when the unit changes");
    await click("#moveBtn");
    await until(() => !sheet());
    const mc = last(c => c.rpc === "move_food")?.args;
    ok(mc?.p_from === "spot" && mc.p_from_id === FAKE.S.f2 && mc.p_to === "compost" && mc.p_amt === 5, "food that went bad goes to compost");
    await until(() => qty(0)?.value === "10");

    location.hash = "#store";
    await until(() => $("#addSpot"));
    await click("#addSpot");
    ok($("#spSave").disabled, "a new spot needs a name");
    await typeIn("#spName", "Freezer chest");
    await click('#spKinds [data-v="frozen"]');
    await click("#spSave");
    await until(() => /Freezer chest/.test(view()) && /Nothing here/.test(view()));
    const nsp = FAKE.spots.find(sp => sp.name === "Freezer chest");
    ok(nsp?.kinds.join() === "frozen" && location.hash === `#spot-${nsp.id}`, "Add spot saves its name and kinds, then opens it");
    await click("#editSpot");
    await typeIn("#spName", "Chest freezer");
    await click("#spSave");
    await until(() => /Chest freezer/.test(view()));
    ok(last(c => c.table === "spots" && c.update)?.update.name === "Chest freezer", "Edit renames a spot");
    await click("#editSpot");
    await click("#spDel");
    await until(() => location.hash === "#store" && /Our store/.test(view()));
    ok(FAKE.spots.find(sp => sp.id === nsp.id).removed_at && !/Chest freezer/.test(view()), "an empty spot can be removed");
    location.hash = `#spot-${FAKE.S.dry}`;
    await until(() => /Save count/.test(view()));
    await click("#editSpot");
    ok($("#spDel").disabled && /Move everything out/.test(sheet()), "a spot with food in it can't be removed");
    closeSheet();

    location.hash = "#store";
    await until(() => $("#pickup"));
    await click("#pickup");
    ok(/Client pickup/.test(sheet()) && document.activeElement === $("#outIn"), "Client pickup opens ready for a scanner");
    $("#outIn").value = "0757528007544";
    await enter("#outIn");
    await until(() => /Done · 1 item/.test(sheet()));
    const so = last(c => c.rpc === "scan_out")?.args;
    ok(so?.p_spot === FAKE.S.dry && so.p_item === "Takis" && so.p_unit === "pkg" && so.p_amt === 1, "a scan takes one off the shelf that holds it");
    $("#outIn").value = "0041220576463";
    await enter("#outIn");
    ok(/No Creamy peanut butter on any shelf count/.test(sheet()), "food that isn't on a shelf says the next count catches it");
    $("#outIn").value = "0000000000000";
    await enter("#outIn");
    ok(/hasn't logged that barcode/.test(sheet()), "a barcode Seed never logged says so");
    await click("#doneOut");
    ok(/1 item out/.test(toastText()) && !sheet(), "Done closes the pickup");

    R = quickRange("all");
    await loadReport();
    const given = rowsOf("given");
    ok(given.some(r => r[1] === "Store fridge 2" && r[2] === "Cabbage" && r[4] === 4 && r[7] === "Recount")
      && given.some(r => r[1] === "Dry goods shelf" && r[2] === "Takis" && r[7] === "Scanned out"),
      "Store given out shows recounts and scans");

    // ── donors ──

    location.hash = "";
    await until(() => $('#view a[href="#donors"]'));
    location.hash = "#donors";
    await until(() => $("[data-donor]"));
    ok(/store #12, Dayton Blvd · Rita Long/.test(view()) && /drop-offs? · last/.test(view()) && /1 donor needs a business name/.test(view()), "Donors lists everyone, with details, drop-offs, and who needs a business name");
    await typeIn("#dnQ", "dayton");
    ok(document.querySelectorAll("[data-donor]").length === 1, "search finds an address");
    await click(`[data-donor="${FAKE.D.north}"]`);
    ok(/Edit donor/.test(sheet()) && $("#dContact").value === "Rita Long", "a donor opens with what's on file");
    $("#dOrg").value = "Hill City Bakery";
    await click("#saveDonor");
    ok(/already a donor/.test(toastText()) && sheet(), "a rename can't make a second donor with the same name");
    $("#dOrg").value = "Northside Market";
    $("#dReach").value = " 423-555-0101 ";
    $("#dContact").value = "";
    await click("#saveDonor");
    await until(() => !sheet());
    const du = last(c => c.table === "donors" && c.update);
    ok(du.where.id === FAKE.D.north && du.update.reach === "423-555-0101" && du.update.contact === null && /423-555-0101/.test(view()), "saving updates that donor, and the list shows it");
    await typeIn("#dnQ", "");
    await click(`[data-donor="${FAKE.D.mark}"]`);
    $("#dAddress").value = "Main St";
    await click("#saveDonor");
    await until(() => !sheet());
    ok(FAKE.donors.find(d => d.id === FAKE.D.mark).address === "Main St", "a donor known only by a contact name can still be updated");
    await click(`[data-donor="${FAKE.D.hill}"]`);
    await click("#archDonor");
    ok(FAKE.donors.find(d => d.id === FAKE.D.hill).archived_at === todayIso() && /Archived[\s\S]*Hill City Bakery/.test(view()), "Archive moves a donor down to Archived");
    await click(`[data-donor="${FAKE.D.hill}"]`);
    await click("#archDonor");
    ok(FAKE.donors.find(d => d.id === FAKE.D.hill).archived_at === null, "Bring back brings them back");
    const marks = FAKE.intakes.filter(i => i.donor_id === FAKE.D.mark).length;
    const norths = FAKE.intakes.filter(i => i.donor_id === FAKE.D.north).length;
    await click(`[data-donor="${FAKE.D.north}"]`);
    await click("#mergeDonor");
    ok(!$(`[data-mg="${FAKE.D.north}"]`), "a donor can't be combined with itself");
    await click(`[data-mg="${FAKE.D.mark}"]`);
    ok(/can't be undone/.test(sheet()) && !last(c => c.rpc === "merge_donors"), "combining asks first");
    await click("#mgGo");
    await until(() => !sheet());
    ok(FAKE.intakes.filter(i => i.donor_id === FAKE.D.north).length === marks + norths && !$(`[data-donor="${FAKE.D.mark}"]`), "the drop-offs move over and the other name is gone");

    location.hash = "#intake";
    await until(() => $("[data-pick]"));
    await click(`[data-pick="${FAKE.D.north}"]`);
    await click("#startIntake");
    await click("[data-editdonor]");
    ok(/Edit donor/.test(sheet()) && $("[data-addline]"), "a donor can be edited from the middle of an intake");
    $("#dAddress").value = "store #14";
    await click("#saveDonor");
    await until(() => !sheet());
    ok(/store #14/.test($("#changeDonor").textContent), "and the intake shows the change");
    await click("#cancelIntake");

    // ── drivers ──

    await out();
    await signInAs("andre@example.com", "drivepass");
    await until(() => /Boxes going out/.test(view()));
    ok($("#tabs").hidden && /Partner org/.test(view()) && /Riverside Fridge/.test(view()), "a driver signs in straight to Drop-off, with no tabs");
    location.hash = "#intake";
    await tick(150);
    ok(/Boxes going out/.test(view()) && !/Who's it from/.test(view()), "a driver sent to #intake stays on Drop-off");
    location.hash = "#reports";
    await tick(150);
    ok(/Boxes going out/.test(view()), "a driver sent to #reports stays on Drop-off");
    location.hash = `#spot-${FAKE.S.dry}`;
    await tick(150);
    ok(/Boxes going out/.test(view()) && !/Rescued/.test(view()) && !/Save count/.test(view()), "or to a store spot");
    FAKE.boxes.find(b => b.fridge_id === FAKE.M.glass).state = "ready";
    location.hash = "#dropoff";
    await until(() => $("#takeBoxes"));
    await click("#takeBoxes");
    await click(`[data-take="${FAKE.M.glass}"]`);
    await until(() => /Taken/.test(sheet()));
    await click(`[data-back="${FAKE.M.glass}"]`);
    await until(() => $(`[data-take="${FAKE.M.glass}"]`));
    ok(FAKE.boxes.find(b => b.fridge_id === FAKE.M.glass).state === "ready", "a driver can put back a box they just took");
    await click(`[data-take="${FAKE.M.glass}"]`);
    await until(() => $(`[data-back="${FAKE.M.glass}"]`));
    FAKE.boxes.find(b => b.fridge_id === FAKE.M.river).taken_by = FAKE.ADMIN;
    await click("#takeDone");
    await until(() => /Out with Elizabeth/.test(view()));
    ok($(`[data-putback="${FAKE.M.glass}"]`) && !$(`[data-putback="${FAKE.M.river}"]`), "a driver gets Put back only on their own box");
    ok(/only put back a box you took/.test((await sb.rpc("set_box", { p_fridge: FAKE.M.river, p_state: "ready" })).error?.message), "and is refused on anyone else's");
    await until(() => !$("#startDrop").disabled);
    await click("#startDrop");
    ok(!$("[data-at]") && /Glass St/.test(view()), "a driver's stops are only the boxes they took");
    await addPhoto();
    await click("#closeDrop");
    await until(() => /Drop closed/.test(view()));
    ok(FAKE.drops[0].by === FAKE.DRIVER && FAKE.drops[0].org === "Partner org" && FAKE.drops[0].status === "stocked", "a driver's drop is recorded under them and their org");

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
