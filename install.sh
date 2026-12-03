#!/usr/bin/env bash
# Agrega WhiteBoard al menú de aplicaciones del usuario (no requiere sudo).
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APPS="$HOME/.local/share/applications"
mkdir -p "$APPS"
cat > "$APPS/whiteboard.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=WhiteBoard
Comment=Pizarra infinita para diagramas, notas e ideas
Exec="$DIR/run.sh" %f
Icon=$DIR/assets/whiteboard.png
Terminal=false
Categories=Office;Graphics;
MimeType=application/x-whiteboard;
StartupWMClass=whiteboard
DESKTOP
chmod +x "$DIR/run.sh"
update-desktop-database "$APPS" >/dev/null 2>&1 || true
echo "Listo: buscá «WhiteBoard» en el menú de aplicaciones."
