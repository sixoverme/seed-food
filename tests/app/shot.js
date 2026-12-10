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
  if (shot === "scan-new") {
    lines(); await to("#intake"); $("[data-scan]").click(); await tick();
    $("#upcIn").value = "0041220576463"; $("#upcIn").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); await tick(400);
  }
  if (shot === "sort") await to("#sort");
  if (shot === "sort-line") { await to("#sort"); $("[data-sort]").click(); await tick(); $('#destSeg [data-v="box"]').click(); }
})();
