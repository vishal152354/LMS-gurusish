#!/bin/sh
# Build Pariksha (gurusish.in/vishal/) and the Music Gym (gurusish.in/vishal/gym/) into one dist folder.
# Then upload both with scripts/ftp-deploy.py.
set -eu
cd "$(dirname "$0")/.."
GYM="${GYM_DIR:-../../gurusish-music-platform}"
[ -f "$GYM/.env.gurusish" ] || { echo "Music platform not found at $GYM (set GYM_DIR)"; exit 1; }
npx tsc -b
npx vite build --mode gurusish
(cd "$GYM" && npx tsc -b && npx vite build --mode gurusish --outDir dist-gurusish --emptyOutDir)
mkdir -p dist/gym
cp -R "$GYM/dist-gurusish/." dist/gym/
cp "$GYM/hosting/.htaccess" dist/gym/.htaccess
echo "Built dist/ with the Music Gym in dist/gym/."
