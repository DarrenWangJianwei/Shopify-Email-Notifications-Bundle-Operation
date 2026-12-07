#!/usr/bin/env bash
set -euo pipefail
umask 077
mkdir -p "${DATA_DIR:-/data}"
chown -R node:node "${DATA_DIR:-/data}"
chmod 700 "${DATA_DIR:-/data}"
exec gosu node node /app/dist/server/main.js
