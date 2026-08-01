#!/usr/bin/env bash
# Rove install script for Raspberry Pi OS (Bookworm)
# Run as the regular user (not root): bash install/install.sh

set -e

ROVE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="$(whoami)"

echo "Installing Rove from $ROVE_DIR"

# System dependencies for pywebview (WebKitGTK)
echo "Installing system packages..."
sudo apt-get update -q
sudo apt-get install -y \
    python3-venv \
    python3-gi \
    python3-gi-cairo \
    gir1.2-gtk-3.0 \
    gir1.2-webkit2-4.1 \
    libgirepository1.0-dev \
    gcc

# Python venv
echo "Creating virtual environment..."
python3 -m venv --system-site-packages "$ROVE_DIR/venv"
"$ROVE_DIR/venv/bin/pip" install --upgrade pip -q
"$ROVE_DIR/venv/bin/pip" install -r "$ROVE_DIR/requirements.txt" -q

# Systemd service
echo "Installing systemd service..."
SERVICE_SRC="$ROVE_DIR/install/rove.service"
SERVICE_DST="/etc/systemd/system/rove@.service"
sudo cp "$SERVICE_SRC" "$SERVICE_DST"
sudo systemctl daemon-reload
sudo systemctl enable "rove@${USER_NAME}.service"

echo ""
echo "Done. Rove will start on next boot."
echo "To start now: sudo systemctl start rove@${USER_NAME}.service"
echo "To view logs: journalctl -u rove@${USER_NAME}.service -f"
