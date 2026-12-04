#!/usr/bin/env bash
set -euo pipefail
umask 077
pids=()
cleanup() { trap - TERM INT EXIT; for pid in "${pids[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done; wait || true; }
trap cleanup TERM INT EXIT
Xvfb :99 -screen 0 1280x900x24 -nolisten tcp & pids+=("$!")
for attempt in $(seq 1 50); do if xdpyinfo -display :99 >/dev/null 2>&1; then break; fi; sleep 0.1; done
xdpyinfo -display :99 >/dev/null
# VNC and its WebSocket bridge listen on loopback only; the app gates every proxy request.
x11vnc -display :99 -localhost -rfbport 5900 -nopw -forever -shared -quiet & pids+=("$!")
websockify --web=/usr/share/novnc 127.0.0.1:6080 127.0.0.1:5900 & pids+=("$!")
node dist/server/main.js & pids+=("$!")
wait -n "${pids[@]}" || true
# An essential child exited; terminate the rest and let Railway restart the service.
exit 1
