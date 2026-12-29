#!/usr/bin/env bash

# The app against a fake Supabase, for a look. What gets added stays in that
# browser and goes nowhere else. The sign-in screen offers three demo
# accounts. The fridge list comes from the real map, read only.
#
#   ./demo.sh               serves http://localhost:8780
#   ./demo.sh 9000          another port
#   ./demo.sh --build DIR   writes the demo site to DIR, for GitHub Pages

set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"

build() {
  local WEB="$1"
  mkdir -p "$WEB"
  cp -r "$ROOT/public/." "$WEB/"
  cp "$ROOT/tests/app/stub.js" "$WEB/vendor/supabase-2.117.2.js"
  cp "$ROOT/demo/demo.js" "$WEB/demo.js"

  # Fake Supabase, real fridge map and Open Food Facts. Both are public reads.

  { cat "$ROOT/public/config.js"; printf 'Object.assign(window.SEED_CONFIG, { url: "http://fake.test", anonKey: "anon-key" });\n'; } > "$WEB/config.js"
  printf 'FAKE.fakeWeb = false;\n' >> "$WEB/vendor/supabase-2.117.2.js"

  # The fake crew includes a booby-trapped name for the tests. Drop it here.

  printf 'FAKE.people = FAKE.people.filter(p => !p.name.includes("<"));\n' >> "$WEB/vendor/supabase-2.117.2.js"

  # What gets added in the demo stays in this browser.

  cat "$ROOT/demo/keep.js" >> "$WEB/vendor/supabase-2.117.2.js"

  # No service worker, so the demo never caches itself over the real app.

  rm "$WEB/sw.js" "$WEB/_headers"
  sed -i 's#navigator.serviceWorker.register("/sw.js")#Promise.resolve()#' "$WEB/app.js"

  # Relative paths, so the site runs under a folder like /seed-food/.

  sed -i -E 's#(src|href)="/#\1="./#g' "$WEB/index.html"
  sed -i 's#<script src="./app.js"></script>#&\n<script src="./demo.js"></script>#' "$WEB/index.html"
  sed -i -E 's#"/([a-z0-9-]+\.(png|svg))"#"./\1"#g; s#"(start_url|scope)": "/"#"\1": "./"#g' "$WEB/manifest.webmanifest"
  touch "$WEB/.nojekyll"
}

if [ "${1:-}" = "--build" ]; then
  build "${2:?usage: ./demo.sh --build DIR}"
  echo "Demo site written to $2"
  exit 0
fi

PORT="${1:-8780}"
WEB="$(mktemp -d)"
trap 'rm -rf "$WEB"' EXIT
build "$WEB"
echo "Seed app (fake data): http://localhost:$PORT"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WEB"
