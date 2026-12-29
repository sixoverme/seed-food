// Puts the app into one named state for a screenshot: /?shot=<name>.
// tests/app/preview.html shows them side by side at phone width.

(async () => {
  const shot = new URLSearchParams(location.search).get("shot");
  const tick = (ms = 120) => new Promise(r => setTimeout(r, ms));
  const as = async id => { FAKE.session = { user: { id } }; history.replaceState(null, "", `/?shot=${shot}`); await boot(); await tick(); };
  const join = async code => { history.replaceState(null, "", `/?join=${code}&shot=${shot}`); await boot(); await tick(); };
  const android = () => { const e = new Event("beforeinstallprompt"); e.prompt = () => {}; window.dispatchEvent(e); };
  const iphone = () => Object.defineProperty(navigator, "userAgent", { get: () => "iPhone", configurable: true });
  const peopleOpen = async () => { await as(FAKE.ADMIN); location.hash = "#people"; await tick(300); };
  await tick();
  if (shot === "join") await join(FAKE.NEW);
  if (shot === "relink") await join(FAKE.RELINK);
  if (shot === "used") await join(FAKE.USED);
  if (shot === "home") { await as(FAKE.ADMIN); android(); }
  if (shot === "iphone") { iphone(); await as(FAKE.VOL); }
  if (shot === "people") await peopleOpen();
  if (shot === "invite") { await peopleOpen(); $("#invite").click(); }
  if (shot === "link") { await peopleOpen(); $("#invite").click(); $("#iname").value = "Dee"; $("#imake").click(); await tick(300); }
  if (shot === "person") { await peopleOpen(); $(`[data-person="${FAKE.VOL}"]`).click(); }

  // Food screens. An intake in progress is put on the phone first.

  const lines = () => store.set(`seed.intake.${FAKE.ADMIN}`, { donor: FAKE.D.north, date: todayIso(), lines: [
    { item: "Cabbage", kind: "produce", how: "weigh", qty: 96.5, unit: "lb", lb_per: 1 },
    { item: "Watermelon", kind: "produce", how: "count", qty: 5, unit: "each", lb_per: 18 },
    { item: "Takis", kind: "grocery", how: "scan", qty: 12, unit: "pkg", lb_per: 0.62, upc: "0757528007544" },
    { item: "Bar soap", kind: "nonfood", how: "count", qty: 24, unit: "each", lb_per: 0.25 },
  ] });
  const to = async hash => { await as(FAKE.ADMIN); location.hash = hash; await tick(400); };
  if (shot === "intake") await to("#intake");
  if (shot === "lines" || shot === "desk") { lines(); await to("#intake"); }
  if (shot === "line") { lines(); await to("#intake"); $("[data-addline]").click(); await tick(); $("#itm").value = "Apples"; $("#itm").dispatchEvent(new Event("change")); }
  if (shot.startsWith("count-sheet") || shot === "count-lines" || shot === "weights") {
    if (shot === "count-sheet-desk") wide = () => true;
    store.set(`seed.intake.${FAKE.ADMIN}`, { donor: FAKE.D.hill, date: todayIso(), lines: [] });
    await to("#intake"); $("[data-count]").click(); await tick();
    const put = (attr, i, v) => { const el = $(`[data-${attr}="${i}"]`); el.value = v; el.dispatchEvent(new Event("input")); };
    for (const [i, n, per] of [[0, 8, 24], [2, 3, 4], [3, 13, 1], [4, 1, ""], [7, 5, 10], [10, 15, 6], [16, 7, 8], [17, 4, 18], [19, 12, 8], [20, 4, "12ct"]]) { put("n", i, n); put("per", i, per); }
    put("name", 19, "Brownies");
    if (shot !== "count-sheet" && shot !== "count-sheet-desk") { $("#cntSave").click(); await tick(); }
    else { $('[data-weigh="0"]').click(); window.scrollTo(0, 0); }
    if (shot === "weights") { $("#finishIntake").click(); await tick(400); R = quickRange("all"); location.hash = "#reports"; await tick(400); $("#addWeights").click(); }
  }
  if (shot === "line-count") { lines(); await to("#intake"); $('[data-usual="Bagels"]').click(); await tick(); $("#perInU").value = "lboz"; $("#perInU").dispatchEvent(new Event("change")); }
  if (shot === "scan-new") {
    lines(); await to("#intake"); $("[data-scan]").click(); await tick();
    $("#upcIn").value = "0041220576463"; $("#upcIn").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); await tick(400);
  }
  if (shot === "sort") await to("#sort");
  if (shot === "sort-line") { await to("#sort"); $("[data-sort]").click(); await tick(); $('#destSeg [data-v="box"]').click(); }
  if (shot === "fridges") await to("#fridges");
  if (shot === "fridge") await to(`#fridge-${FAKE.M.north}`);
  if (shot === "compost") { await to("#fridges"); $("#pickedUp").click(); }
  if (shot === "dropoff") await to("#dropoff");
  const stop = async () => {
    await to("#dropoff"); $("#startDrop").click(); await tick();
    const cv = document.createElement("canvas");
    cv.width = 400; cv.height = 240;
    const g = cv.getContext("2d");
    g.fillStyle = "#dfe8e2"; g.fillRect(0, 0, 400, 240);
    g.fillStyle = "#4f8a3a"; [90, 130, 170].forEach(x => { g.beginPath(); g.arc(x, 130, 18, 0, 7); g.fill(); });
    g.fillStyle = "#c8962a"; g.fillRect(60, 40, 60, 40); g.fillRect(130, 40, 60, 40);
    trip.photo = new Blob(["x"], { type: "image/jpeg" });
    trip.url = cv.toDataURL("image/jpeg");
    trip.status = "low";
    drawDrop();
  };
  if (shot === "stop") await stop();
  if (shot === "done") {
    await stop();
    Object.assign(trip, { step: 2, name: "Riverside Fridge", kept: goingBox(FAKE.M.river).lines, lb: boxLb(goingBox(FAKE.M.river).lines) });
    drawDrop(true);
  }
  if (shot === "store") await to("#store");
  if (shot === "spot") await to(`#spot-${FAKE.S.f2}`);
  if (shot === "pickup") { await to("#store"); $("#pickup").click(); }
  if (shot === "reports" || shot === "export") { R = quickRange("all"); await to("#reports"); await tick(300); }
  if (shot === "export") $("#export").click();
  if (shot === "driver") { FAKE.session = { user: { id: FAKE.DRIVER } }; history.replaceState(null, "", `/?shot=${shot}`); await boot(); await tick(300); }
})();
