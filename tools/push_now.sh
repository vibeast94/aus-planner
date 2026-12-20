#!/usr/bin/env bash
# push main using the GitHub credential stored in Windows Credential Manager
cd "$(dirname "$0")/.." || exit 1
export PW="$(powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tools/readcred.ps1" 2>/dev/null | tr -d "[:space:]")"
if [ -n "$PW" ]; then
  GIT_TERMINAL_PROMPT=0 git -c credential.helper= -c credential.helper='!f(){ echo username=vibeast94; echo "password=$PW"; }; f' push -q origin main && echo "pushed"
else
  echo "no credential"
fi
