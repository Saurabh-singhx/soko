#!/usr/bin/env bash
# Repair the installed Soko application; run as the desktop user, not with sudo.
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  echo 'Run this script as your desktop user; it requests sudo for the installation only.' >&2
  exit 1
fi
if [ ! -x /opt/Soko/soko ] || [ ! -f /opt/Soko/chrome-sandbox ]; then
  echo 'Install the Soko .deb package first.' >&2
  exit 1
fi
sudo chown -R root:root /opt/Soko
sudo chmod -R go-w /opt/Soko
sudo chmod 4755 /opt/Soko/chrome-sandbox
startup_dir="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
mkdir -p "$startup_dir"
cat > "$startup_dir/soko.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Soko
Exec=/opt/Soko/soko --autostart
Hidden=false
X-GNOME-Autostart-enabled=true
Comment=Soko Dynamic Island HUD & Android Device Companion
Icon=soko
Categories=Utility;
DESKTOP
printf 'Soko will launch from /opt/Soko at your next desktop login.\n'
