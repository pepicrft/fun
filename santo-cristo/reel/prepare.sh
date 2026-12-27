#!/bin/bash
# Builds everything the Reel page needs, plus the audio mix, into build/.
set -e
cd "$(dirname "$0")"
mkdir -p build
(cd .. && npm run build)
npx esbuild reel.js --bundle --format=esm --target=es2022 --outfile=build/reel.js
python3 captions.py
bash mix.sh
