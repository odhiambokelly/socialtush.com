#!/bin/bash
# Rebuild assets/js/speedtest-engine.js from the MIT-licensed @cloudflare/speedtest package.
set -e
V=${1:-1.17.0}
T=$(mktemp -d); cd "$T"
npm init -y >/dev/null && npm i "@cloudflare/speedtest@$V" esbuild >/dev/null
echo "import SpeedTest from '@cloudflare/speedtest'; window.CFSpeedTest = SpeedTest;" > entry.js
npx esbuild entry.js --bundle --minify --format=iife --target=es2018 --legal-comments=none --outfile=out.js
OUT="$(cd - >/dev/null; pwd)/assets/js/speedtest-engine.js"
{ printf '/*! @cloudflare/speedtest v%s | MIT License | Copyright (c) 2023 Cloudflare | https://github.com/cloudflare/speedtest\n * Bundled for SocialTush (window.CFSpeedTest). Rebuild: tools/build-speedtest-engine.sh */\n' "$V"; cat out.js; } > "$OUT"
echo "wrote $OUT"
