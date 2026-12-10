#!/usr/bin/env bash

# Runs every test. The SQL rules in PGlite, the claim function in Deno against
# a fake API, then the real app in headless Chrome against a fake Supabase.
# Nothing here reaches a real Supabase project.

set -euo pipefail
T="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$T")"
export PATH="/home/daniel/.nvm/versions/node/v22.13.0/bin:$PATH"
fail=0

MIG="$(mktemp)"

echo "== SQL rules"
cd "$T/sql"
[ -d node_modules ] || npm install --silent
for m in "$ROOT"/supabase/migrations/*.sql; do cat "$m"; echo; done > "$MIG"
node test.mjs "$MIG" || fail=1

echo "== Food rules"
node food.mjs "$MIG" || fail=1

echo "== Claim function"
node "$T/functions.mjs" "$ROOT" || fail=1

echo "== App in Chrome"
WEB="$(mktemp -d)"
PROF="$(mktemp -d)"
cp -r "$ROOT/public/." "$WEB/"
cp "$T/app/stub.js" "$WEB/vendor/supabase-2.117.2.js"
cp "$T/app/flows.js" "$WEB/flows.js"
printf 'window.SEED_CONFIG = { url: "http://fake.test", anonKey: "anon-key", map: { url: "http://map.test", anonKey: "map-key" } };\n' > "$WEB/config.js"
sed -i 's#<script src="/app.js"></script>#&\n<script src="/flows.js"></script>#' "$WEB/index.html"
setsid python3 -m http.server 8771 --directory "$WEB" > /dev/null 2>&1 < /dev/null &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -rf "$WEB" "$PROF" "$MIG"' EXIT
sleep 1
res="$(google-chrome --headless=new --disable-gpu --no-sandbox --user-data-dir="$PROF" --window-size=390,844 \
  --virtual-time-budget=60000 --dump-dom "http://localhost:8771/" 2>/dev/null \
  | python3 -c 'import sys,re,html; m=re.search(r"<pre id=\"testout\">(.*?)</pre>", sys.stdin.read(), re.S); print(html.unescape(m.group(1)) if m else "FAIL  NO TEST OUTPUT")')"
echo "$res"
echo "$res" | grep -q "^FAIL" && fail=1

echo
[ "$fail" = 0 ] && echo "ALL PASSED" || echo "SOMETHING FAILED"
exit "$fail"
