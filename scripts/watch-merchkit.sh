#!/bin/bash
set -u
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm use 22 >/dev/null

if pm2 describe merchkit 2>/dev/null | grep -q "online"; then
  exit 0
fi

pm2 resurrect >/dev/null 2>&1 || true

if pm2 describe merchkit 2>/dev/null | grep -q "online"; then
  exit 0
fi

pm2 start "$HOME/apps/merchkit/start.sh" --name merchkit
