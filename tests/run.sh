#!/usr/bin/env bash

# Runs every test, all five parts at once. The SQL rules in PGlite, the claim
# function in Deno against a fake API, and the real app in headless Chrome
# against a fake Supabase, and the barcode scanner on a fake camera.
# Nothing here reaches a real Supabase project.

set -euo pipefail
T="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$T")"
export PATH="/home/daniel/.nvm/versions/node/v22.13.0/bin:$PATH"
fail=0

MIG="$(mktemp)"
LOGS="$(mktemp -d)"

cd "$T/sql"
[ -d node_modules ] || npm install --silent
for m in "$ROOT"/supabase/migrations/*.sql; do cat "$m"; echo; done > "$MIG"
node test.mjs "$MIG" > "$LOGS/sql" 2>&1 & SQL=$!
node food.mjs "$MIG" > "$LOGS/food" 2>&1 & FOOD=$!
node "$T/functions.mjs" "$ROOT" > "$LOGS/claim" 2>&1 & CLAIM=$!
python3 "$T/app/camera.py" "$ROOT" > "$LOGS/camera" 2>&1 & CAMERA=$!

WEB="$(mktemp -d)"
PROF="$(mktemp -d)"
cp -r "$ROOT/public/." "$WEB/"
cp "$T/app/stub.js" "$WEB/vendor/supabase-2.117.2.js"
cp "$T/app/flows.js" "$WEB/flows.js"
printf 'window.SEED_CONFIG = { url: "http://fake.test", anonKey: "anon-key", map: { url: "http://map.test", anonKey: "map-key" } };\n' > "$WEB/config.js"
sed -i 's#<script src="/app.js"></script>#&\n<script src="/flows.js"></script>#' "$WEB/index.html"
setsid python3 -m http.server 8771 --directory "$WEB" > /dev/null 2>&1 < /dev/null &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -rf "$WEB" "$PROF" "$MIG" "$LOGS"' EXIT
sleep 1
res="$(google-chrome --headless=new --disable-gpu --no-sandbox --user-data-dir="$PROF" --window-size=390,844 \
  --virtual-time-budget=60000 --dump-dom "http://localhost:8771/" 2>/dev/null \
  | python3 -c 'import sys,re,html; m=re.search(r"<pre id=\"testout\">(.*?)</pre>", sys.stdin.read(), re.S); print(html.unescape(m.group(1)) if m else "FAIL  NO TEST OUTPUT")')"

wait $SQL || fail=1
wait $FOOD || fail=1
wait $CLAIM || fail=1
wait $CAMERA || fail=1
echo "== SQL rules"; cat "$LOGS/sql"
echo "== Food rules"; cat "$LOGS/food"
echo "== Claim function"; cat "$LOGS/claim"
echo "== App in Chrome"; echo "$res"
echo "== Camera"; cat "$LOGS/camera"
echo "$res" | grep -q "^FAIL" && fail=1

echo
[ "$fail" = 0 ] && echo "ALL PASSED" || echo "SOMETHING FAILED"
exit "$fail"
