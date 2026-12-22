#!/bin/bash
# Double-click on a Mac (or run: bash run.command) to start Material scanner.
cd "$(dirname "$0")"
PORT=8765
IP=$(ipconfig getifaddr en0 2>/dev/null)
echo "Material scanner is running."
echo "  On this Mac:  http://localhost:$PORT"
[ -n "$IP" ] && echo "  On your phone, same Wi-Fi: http://$IP:$PORT"
echo "Leave this window open. Press Ctrl+C to stop."
(sleep 1; open "http://localhost:$PORT") &
python3 -m http.server $PORT --bind 0.0.0.0
