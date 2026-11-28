#!/usr/bin/env bash
# rebuild the single-file app, then commit and push if anything changed
cd "$(dirname "$0")" || exit 1
python build/build.py >/dev/null 2>&1 || echo "build skipped"
git add -A
git diff --cached --quiet && { echo "no changes"; exit 0; }
git commit -q -m "daily update $(date +%Y-%m-%d)"
git push -q origin main 2>/dev/null || echo "push failed: no remote or not signed in"
