#!/bin/bash
# Double-click on a Mac to start iPolutWise. Phones on the same Wi-Fi can open the second address it prints.
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  PY=""
  for c in python3.13 python3.12 python3.11 python3.10 python3; do
    if command -v $c >/dev/null && $c -c 'import sys; sys.exit(sys.version_info < (3,10))' 2>/dev/null; then PY=$c; break; fi
  done
  if [ -z "$PY" ]; then
    echo "iPolutWise needs Python 3.10 or newer. Install it from https://www.python.org/downloads/ (or: brew install python), then run this again."
    read -r; exit 1
  fi
  echo "First run: setting up with $PY (needs internet)…"
  $PY -m venv .venv && .venv/bin/pip install -q -r requirements.txt || { rm -rf .venv; echo "Setup failed."; read -r; exit 1; }
fi
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env. Put your Claude API key in it (ANTHROPIC_API_KEY=...) so scanning and chat work."
fi
if [ -f .env ]; then set -a; . ./.env; set +a; fi
PORT=${PORT:-8765}
IP=$(ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}')
echo ""
echo "  On this computer:  http://localhost:$PORT"
[ -n "$IP" ] && echo "  On your phone:     http://$IP:$PORT   (same Wi-Fi)"
echo "  Close this window to stop."
echo ""
(sleep 1.5; open "http://localhost:$PORT" 2>/dev/null) &
PORT=$PORT .venv/bin/python server.py
