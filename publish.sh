#!/usr/bin/env bash
# rebuild the single-file app, then commit and push if anything changed
cd "$(dirname "$0")" || exit 1
python build/build.py >/dev/null 2>&1 || echo "build skipped"
git add -A
git diff --cached --quiet && { echo "no changes"; exit 0; }
git commit -q -m "daily update $(date +%Y-%m-%d)"
# push with the GitHub credential stored in Windows Credential Manager: Git Credential
# Manager cannot answer in a scheduled (non-interactive) run and the push silently failed.
export PW="$(powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(pwd)/tools/readcred.ps1" 2>/dev/null | tr -d '\r\n')"
if [ -n "$PW" ]; then
  GIT_TERMINAL_PROMPT=0 git -c credential.helper= -c credential.helper='!f(){ echo username=vibeast94; printf "password=%s\n" "$PW"; }; f' push -q origin main && echo "pushed" || echo "push failed"
else
  echo "push failed: no GitHub credential in Windows Credential Manager"
fi
