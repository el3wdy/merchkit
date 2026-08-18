#!/bin/bash
set -euo pipefail
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 22 >/dev/null
cd "$HOME/apps/merchkit"
set -a
. "$HOME/apps/merchkit/.env"
set +a
export NODE_ENV=production
export PORT=3050
unset HOST
exec npx react-router-serve ./build/server/index.js
