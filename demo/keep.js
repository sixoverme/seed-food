
// Demo only. Keeps the made-up data, and whatever gets added, in this browser,
// so a reload doesn't lose it. Start over (in demo.js) clears it.

(() => {
  const KEY = "seed.demo.v1";
  const KEEP = ["session", "users", "people", "invites", "donors", "intakes", "lines", "products", "spots", "boxes", "events", "pickups", "drops"];
  let was = "";
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) for (const k of KEEP) if (k in saved) FAKE[k] = saved[k];
  } catch {}

  // Every box that's out needs someone who has it.

  FAKE.boxes.filter(b => b.state === "out" && !b.taken_by).forEach(b => { b.taken_by = FAKE.DRIVER; });
  const keep = () => {
    if (window.DEMO_RESET) return;
    const now = JSON.stringify(Object.fromEntries(KEEP.map(k => [k, FAKE[k]])));
    if (now === was) return;
    try { localStorage.setItem(KEY, now); was = now; } catch {}
  };
  setInterval(keep, 700);
  addEventListener("pagehide", keep);
  document.addEventListener("visibilitychange", keep);
})();
