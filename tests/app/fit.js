// Opens every screen in frames as wide as common phones, tablets, and laptops,
// and fails if anything sticks out of its card or off the page.

(async () => {
  const out = [];
  const tick = ms => new Promise(r => setTimeout(r, ms));
  const SHOTS = ["lines", "desk", "sort", "store", "spot", "fridges", "fridge", "dropoff", "driver", "driver-open", "driver-stop", "stop", "done", "reports", "donors", "people", "home"];
  const check = async (w, shot) => {
    const f = document.createElement("iframe");
    f.style.cssText = `width:${w}px;height:760px;border:0;position:absolute;left:0;top:0`;
    f.src = `/index.html?shot=${shot}`;
    document.body.append(f);
    await new Promise(r => { f.onload = r; });
    await tick(1600);
    const d = f.contentDocument;
    for (let i = 0; i < 60 && (d.querySelectorAll("#view *").length < 3 || /Loading…/.test(d.querySelector("#view").textContent)); i++) await tick(100);
    const bad = new Set();
    if (d.documentElement.scrollWidth > w) bad.add(`page is ${d.documentElement.scrollWidth} wide`);
    const seen = d.querySelector("#view").querySelectorAll("*");
    for (const el of seen) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const card = el.parentElement.closest(".card");
      const edge = card ? card.getBoundingClientRect().right : w;
      if (r.right > edge + 1) bad.add(`${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).split(" ")[0] : ""} +${Math.round(r.right - edge)}`);
    }
    out.push(`${bad.size || seen.length < 3 ? "FAIL" : "PASS"}  ${shot} fits at ${w}${bad.size ? `: ${[...bad].slice(0, 4).join(", ")}` : ""}`);
    f.remove();
  };
  const jobs = [360, 390, 768, 900, 1024, 1112, 1180, 1280].flatMap(w => SHOTS.map(s => [w, s]));
  while (jobs.length) await Promise.all(jobs.splice(0, 5).map(j => check(...j)));
  const pre = document.createElement("pre");
  pre.id = "testout";
  pre.textContent = out.join("\n");
  document.body.append(pre);
})();
