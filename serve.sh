#!/usr/bin/env bash
# Sirve la versión web en http://localhost:8765 (también podés abrir web/index.html directamente).
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${1:-8765}"
echo "WhiteBoard en http://localhost:$PORT  (Ctrl+C para detener)"
command -v xdg-open >/dev/null && (sleep 1; xdg-open "http://localhost:$PORT") &
exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR/web"
