#!/usr/bin/env bash
# Inicia WhiteBoard. Crea el entorno virtual la primera vez.
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ ! -x "$DIR/.venv/bin/python" ]; then
    python3 -m venv "$DIR/.venv"
    "$DIR/.venv/bin/pip" install -q -r "$DIR/requirements.txt"
fi
cd "$DIR"
exec "$DIR/.venv/bin/python" -m whiteboard "$@"
