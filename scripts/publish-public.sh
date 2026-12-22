#!/bin/bash
# Only build reviewable local release archives. No upload or repository mutation.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python3 -I -B scripts/snapshot.py "$@"
