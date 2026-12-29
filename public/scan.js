// Reads barcodes with the phone's camera. Android phones have a reader built
// in. Everything else, iPhones included, loads the one in vendor/ the first
// time. Pictures never leave the phone.
//
// Loads before intake.js. Uses $, esc from app.js.


// ── barcode numbers ─────────────────────────────────────────────────────────

const BARCODES = ["upc_a", "upc_e", "ean_13", "ean_8"];

// Small packages carry a squeezed 8-digit UPC-E. This is the full number.

function fullUpc(e) {
  const [n, a, b, c, d, x, f, chk] = e;
  const mid = f <= "2" ? a + b + f + "0000" + c + d + x : f === "3" ? a + b + c + "00000" + d + x
    : f === "4" ? a + b + c + d + "00000" + x : a + b + c + d + x + "0000" + f;
  return n + mid + chk;
}

// One product, one number, however it was scanned: a 12-digit UPC is a 13-digit
// EAN with a 0 in front. null = not a barcode number.

function cleanUpc(raw, format = "") {
  let d = String(raw).replace(/\D/g, "");
  if (format === "upc_e" && d.length === 8) d = fullUpc(d);
  if (!/^\d{8,14}$/.test(d)) return null;
  return d.length === 12 ? `0${d}` : d;
}

// The last digit checks the rest, which catches a misread.

function goodUpc(d) {
  const [chk, ...rest] = [...d].reverse().map(Number);
  return (10 - rest.reduce((a, n, i) => a + n * (i % 2 ? 1 : 3), 0) % 10) % 10 === chk;
}


// ── the reader ──────────────────────────────────────────────────────────────

let reader = null;
const vendor = f => new URL(`vendor/${f}`, document.baseURI).href;

function barcodeReader() {
  return reader ??= (async () => {
    try {
      const has = await window.BarcodeDetector.getSupportedFormats();
      if (BARCODES.every(f => has.includes(f))) return new window.BarcodeDetector({ formats: BARCODES });
    } catch {}
    await new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = vendor("barcode-detector-3.2.6.js");
      s.onload = ok;
      s.onerror = () => no(new Error("reader"));
      document.head.append(s);
    });
    const api = window.BarcodeDetectionAPI;
    api.prepareZXingModule({ overrides: { locateFile: (path, prefix) => path.endsWith(".wasm") ? vendor("zxing-reader-3.1.9.wasm") : prefix + path } });
    return new api.BarcodeDetector({ formats: BARCODES });
  })().catch(e => { reader = null; throw e; });
}


// ── the camera ──────────────────────────────────────────────────────────────

// The stream stays open between scans, so the next one starts right away and
// iPhones don't ask again. closeSheet() turns it off. cam.last is the code just
// read. It has to leave the picture before it counts again.

const cam = { stream: null, run: 0, last: null, seen: 0 };

function camOff() {
  cam.run++;
  cam.stream?.getTracks().forEach(t => t.stop());
  Object.assign(cam, { stream: null, last: null });
}

function camTrouble(e) {
  if (e?.name === "NotAllowedError") return "The camera is blocked. Allow it for this site in your browser's settings, then try again. If you opened this inside Facebook or another app, open it in Chrome or Safari.";
  if (e?.name === "NotFoundError" || e?.name === "NoCamera") return "No camera to use here. Type the numbers under the barcode instead.";
  if (e?.name === "NotReadableError") return "Another app is using the camera. Close it and try again.";
  return "The scanner didn't load. Check your signal and try again, or type the numbers.";
}

// Shows the camera in box and calls onCode(number) for each barcode. Stops when
// box leaves the page or camOff() is called.

async function camera(box, onCode) {
  const run = ++cam.run;
  const live = () => run === cam.run && box.isConnected;
  const again = msg => {
    box.innerHTML = `<div class="note">${esc(msg)}</div><button class="btn alt slim" data-cam>Try the camera again</button>`;
    $("[data-cam]", box).onclick = () => camera(box, onCode);
  };
  box.innerHTML = `<div class="cam"><video playsinline muted autoplay></video><i></i>
    <button class="btn alt slim fit" data-torch hidden>Light</button></div>
    <p class="small muted" data-say style="margin:6px 2px 0">Starting the camera…</p>`;
  const video = $("video", box);
  let rd;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("none"), { name: "NoCamera" });
    if (!cam.stream?.active) {
      const st = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!live()) return st.getTracks().forEach(t => t.stop());
      cam.stream = st;
    }
    video.srcObject = cam.stream;
    await video.play();
    rd = await barcodeReader();
  } catch (e) {
    if (live()) { camOff(); again(camTrouble(e)); }
    return;
  }
  if (!live()) return;
  $("[data-say]", box).textContent = "Point it at the barcode, about a hand away.";

  const track = cam.stream.getVideoTracks()[0];
  const can = track.getCapabilities?.() ?? {};
  if (can.focusMode?.includes("continuous")) track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
  const torch = $("[data-torch]", box);
  torch.hidden = !can.torch;
  let lit = false;
  torch.onclick = () => { lit = !lit; track.applyConstraints({ advanced: [{ torch: lit }] }).catch(() => {}); };

  // Two reads in a row have to agree.

  cam.seen = Date.now();
  let before = null;
  let misses = 0;
  while (live()) {
    if (document.hidden || track.readyState === "ended") {
      camOff();
      return again("The camera stopped.");
    }
    let code = null;
    try {
      const hit = (await rd.detect(video))[0];
      const c = hit && cleanUpc(hit.rawValue, hit.format);
      if (c && goodUpc(c)) code = c;
      misses = 0;
    } catch {
      if (++misses > 40) { if (live()) { camOff(); again(camTrouble()); } return; }
    }
    if (!live()) return;
    const now = Date.now();
    if (cam.last && now - cam.seen > 1200) cam.last = null;
    if (code && code === cam.last) cam.seen = now;
    else if (code && code === before) {
      Object.assign(cam, { last: code, seen: now });
      navigator.vibrate?.(60);
      await onCode(code);
    }
    before = code;
    await new Promise(r => setTimeout(r, 90));
  }
}

// The camera with a box for typed numbers under it. A Bluetooth or USB scanner
// types into that box, so it holds the cursor, but a phone's keyboard stays
// down until someone taps it.

function scanBox(id) {
  return `<div id="camBox">${wide() ? `<button class="btn alt slim fit" data-cam>Use the camera</button>` : ""}</div>
    <label class="f" for="${id}">Or type the numbers</label>
    <input class="t" id="${id}" inputmode="none" placeholder="under the barcode, then Enter" autocomplete="off" enterkeyhint="go">
    <p class="small muted" style="margin:6px 2px 0">A Bluetooth or USB scanner works here too.</p>`;
}

function bindScan(b, id, onCode) {
  const inp = $(`#${id}`, b);
  const box = $("#camBox", b);
  const typed = async () => {
    const c = cleanUpc(inp.value);
    if (!inp.value.trim()) return;
    if (!c) return toast("That barcode doesn't look right. Check the numbers.");
    inp.value = "";
    await onCode(c);
  };
  inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); typed(); } };
  inp.onclick = () => { if (inp.inputMode !== "numeric") { inp.inputMode = "numeric"; inp.blur(); inp.focus(); } };
  if (wide()) $("[data-cam]", box).onclick = () => camera(box, onCode);
  else camera(box, onCode);
}
