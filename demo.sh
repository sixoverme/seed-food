#!/usr/bin/env bash

# Runs the app on this computer against a fake Supabase, for a look.
# Nothing is saved anywhere, and a reload starts the fake data over. Sign in
# as eliz@example.com / adminpass (admin), ann@example.com / annpass12
# (volunteer), or andre@example.com / drivepass (driver). The fridge list in
# Sort comes from the real map, read only.
#
#   ./demo.sh          serves http://localhost:8780
#   ./demo.sh 9000     another port

set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${1:-8780}"
WEB="$(mktemp -d)"
trap 'rm -rf "$WEB"' EXIT

cp -r "$ROOT/public/." "$WEB/"
cp "$ROOT/tests/app/stub.js" "$WEB/vendor/supabase-2.117.2.js"

# Fake Supabase, real fridge map and Open Food Facts. Both are public reads.

{ cat "$ROOT/public/config.js"; printf 'Object.assign(window.SEED_CONFIG, { url: "http://fake.test", anonKey: "anon-key" });\n'; } > "$WEB/config.js"
printf 'FAKE.fakeWeb = false;\n' >> "$WEB/vendor/supabase-2.117.2.js"

# The fake crew includes a booby-trapped name for the tests. Drop it here.
printf 'FAKE.people = FAKE.people.filter(p => !p.name.includes("<"));\n' >> "$WEB/vendor/supabase-2.117.2.js"

# No service worker, so the demo never caches itself over the real app.
rm "$WEB/sw.js"

echo "Seed app (fake data): http://localhost:$PORT"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WEB"
