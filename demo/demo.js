// Demo only, never part of the real app. A strip across the top says the data
// is made up, and the sign-in screen offers the three demo accounts.

(() => {
  const css = document.createElement("style");
  css.textContent = `
    body { padding-top: 34px; }
    .demo-strip {
      position: fixed; top: 0; left: 0; right: 0; height: 34px; z-index: 30;
      background: var(--ink); color: #fff; font: 700 14px/34px "Atkinson Hyperlegible", system-ui, sans-serif;
      text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 10px;
    }
    .top { top: 34px; }
    .demo-who .btn { margin-top: 8px; }
    @media (min-width: 900px) {
      body.nav nav.tabs { top: 34px; }
      body.nav .brand { top: 58px; }
    }`;
  document.head.append(css);

  const strip = document.createElement("div");
  strip.className = "demo-strip";
  strip.textContent = "Demo with made-up data. Nothing is saved.";
  document.body.prepend(strip);

  const ACCOUNTS = [
    ["eliz@example.com", "adminpass", "Elizabeth, admin"],
    ["ann@example.com", "annpass12", "Ann, volunteer"],
    ["andre@example.com", "drivepass", "Andre, partner-org driver"],
  ];

  const offer = () => {
    const form = document.querySelector("#view #f");
    const signIn = /^Sign in$/.test(document.querySelector("#view h1")?.textContent ?? "");
    if (!form || !signIn || document.querySelector(".demo-who")) return;
    const card = document.createElement("div");
    card.className = "card demo-who";
    card.style.marginTop = "16px";
    card.innerHTML = `<div class="nm">Try it as</div>
      <p class="small muted" style="margin:2px 0 0">A reload starts the made-up data over.</p>
      ${ACCOUNTS.map(([, , who], i) => `<button class="btn alt" data-demo="${i}">${who}</button>`).join("")}`;
    form.after(card);
    card.querySelectorAll("[data-demo]").forEach(b => b.onclick = () => {
      const [em, pw] = ACCOUNTS[b.dataset.demo];
      document.querySelector("#em").value = em;
      document.querySelector("#pw").value = pw;
      form.requestSubmit();
    });
  };

  new MutationObserver(offer).observe(document.querySelector("#view"), { childList: true });
  offer();
})();
