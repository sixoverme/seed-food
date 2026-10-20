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
})();
