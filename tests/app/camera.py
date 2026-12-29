"""Points a fake camera at a drawn barcode and runs the real scanner on it.

Chrome plays a short video as its camera. The app opens it, the reader in
vendor/ finds the barcode, and the page posts what happened back here. This
runs in real time, apart from flows.js, because video needs a real clock.

python3 camera.py <repo root>
"""
import http.server, json, os, shutil, signal, subprocess, sys, tempfile, threading
from functools import partial

ROOT = os.path.abspath(sys.argv[1])
UPC = "012000001291"
PORT = 8776

L = "0001101 0011001 0010011 0111101 0100011 0110001 0101111 0111011 0110111 0001011".split()


def bars(upc):
    flip = lambda s: "".join("10"[int(c)] for c in s)
    left = "".join(L[int(c)] for c in upc[:6])
    right = "".join(flip(L[int(c)]) for c in upc[6:])
    return "101" + left + "01010" + right + "101"


def picture(path):
    w, h, px = 640, 480, 3
    code = bars(UPC)
    x0 = (w - len(code) * px) // 2
    row = bytearray([225] * w)
    for i, c in enumerate(code):
        if c == "1":
            row[x0 + i * px:x0 + (i + 1) * px] = bytes([30] * px)
    blank = bytes([225] * w)
    with open(path, "wb") as f:
        f.write(b"P5 %d %d 255\n" % (w, h))
        for y in range(h):
            f.write(row if 150 < y < 330 else blank)


PAGE = """<script>(async () => {
  const out = [];
  const ok = (c, m) => out.push(`${c ? "PASS" : "FAIL"}  ${m}`);
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
  const sheet = () => $("#sheetBody").textContent;
  try {
    FAKE.session = { user: { id: FAKE.ADMIN } };
    store.set(`seed.intake.${FAKE.ADMIN}`, { donor: FAKE.D.north, date: todayIso(), lines: [] });
    location.hash = "#intake";
    await boot();
    await until(() => $("[data-scan]"), 5000);
    $("[data-scan]").click();
    const read = await until(() => $("#qty"), 15000);
    ok(read && /Aquafina/.test($(".formhead").textContent), `the camera reads a barcode and fills in the item${read ? "" : ": " + sheet().slice(0, 200)}`);
    ok(cam.last === "0" + "UPC", "with every digit right");
    $("#qty").value = "4";
    $("#qty").dispatchEvent(new Event("input"));
    $("#addLine").click();
    ok(await until(() => /4 cases aquafina/.test($("#view").textContent) && $("#camBox video"), 3000), "adding it opens the camera again");
    await new Promise(r => setTimeout(r, 2000));
    ok(!$("#qty"), "a barcode still in view isn't counted twice");
    const track = cam.stream?.getVideoTracks()[0];
    closeSheet();
    ok(track?.readyState === "ended" && !cam.stream, "closing the sheet turns the camera off");
  } catch (e) { ok(false, `crashed: ${e.message}`); }
  fetch("/done", { method: "POST", body: out.join("\\n") });
})();</script>""".replace("UPC", UPC, 1)

done = threading.Event()
result = ["FAIL  the camera test never finished"]


class Site(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        result[0] = self.rfile.read(int(self.headers["Content-Length"])).decode()
        self.send_response(204)
        self.end_headers()
        done.set()

    def log_message(self, *a):
        pass


tmp = tempfile.mkdtemp()
web, prof = f"{tmp}/web", f"{tmp}/prof"
chrome = server = None
try:
    shutil.copytree(f"{ROOT}/public", web)
    shutil.copy(f"{ROOT}/tests/app/stub.js", f"{web}/vendor/supabase-2.117.2.js")
    cfg = {"url": "http://fake.test", "anonKey": "k", "map": {"url": "http://map.test", "anonKey": "k"}}
    open(f"{web}/config.js", "w").write(f"window.SEED_CONFIG = {json.dumps(cfg)};")
    page = open(f"{web}/index.html").read()
    open(f"{web}/index.html", "w").write(page.replace("</body>", PAGE + "</body>"))
    picture(f"{tmp}/bar.pgm")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-loop", "1", "-i", f"{tmp}/bar.pgm", "-t", "2", "-r", "10",
                    "-pix_fmt", "yuvj420p", "-q:v", "3", f"{tmp}/bar.mjpeg"], check=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), partial(Site, directory=web))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    chrome = subprocess.Popen(
        ["google-chrome", "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", f"--user-data-dir={prof}",
         "--window-size=500,900", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
         f"--use-file-for-fake-video-capture={tmp}/bar.mjpeg", f"http://localhost:{PORT}/"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    done.wait(35)
finally:
    if chrome:
        os.killpg(chrome.pid, signal.SIGKILL)
        chrome.wait()
    if server:
        server.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)

print(result[0])
sys.exit("FAIL" in result[0])
