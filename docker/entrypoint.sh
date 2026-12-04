#!/usr/bin/env bash
set -euo pipefail
umask 077
# Railway mounts volumes as root. Only the startup permission adjustment is root.
mkdir -p "${DATA_DIR:-/data}"
chown -R pwuser:pwuser "${DATA_DIR:-/data}"
chmod 700 "${DATA_DIR:-/data}"
exec gosu pwuser /app/docker/run.sh
