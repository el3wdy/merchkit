#!/bin/bash
# Push local Merchkit to kit.gulfstore.com (rsync → prisma → build → pm2 restart).
#
# Usage (from anywhere):
#   ./scripts/deploy-live.sh              # rsync + prisma + build + pm2 restart
#   ./scripts/deploy-live.sh --rsync-only # copy files only
#   ./scripts/deploy-live.sh --restart    # rebuild + pm2 restart, skip rsync
#   ./scripts/deploy-live.sh --deps       # full deploy, also npm ci (package.json changed)
#
# npm ci also runs automatically when package.json or package-lock.json
# differs from the VPS copy.
# See apps/merchkit/DEPLOY.md for the same steps by hand.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/kit_servspacelinkus}"
SSH_HOST="${SSH_HOST:-kit@serv.spacelink.us}"
SSH_PORT="${SSH_PORT:-22}"
REMOTE="${REMOTE:-$SSH_HOST:~/apps/merchkit/}"
SSH=(ssh -p "$SSH_PORT" -i "$SSH_KEY" -o BatchMode=yes "$SSH_HOST")

MODE="full"
INSTALL_DEPS=0
for arg in "$@"; do
  case "$arg" in
    --rsync-only) MODE="rsync" ;;
    --restart) MODE="restart" ;;
    --full) MODE="full" ;;
    --deps) INSTALL_DEPS=1 ;;
    -h|--help)
      sed -n '2,14p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown flag: $arg" >&2
      echo "Use --rsync-only, --restart, --deps, or no flag for a full deploy." >&2
      exit 1
      ;;
  esac
done

rsync_code() {
  echo "==> rsync → $REMOTE"
  rsync -avz --delete \
    --exclude 'node_modules' \
    --exclude '.git' \
    --exclude '.cache' \
    --exclude 'build' \
    --exclude '.react-router' \
    --exclude 'prisma/dev.sqlite' \
    --exclude 'prisma/dev.sqlite-journal' \
    --exclude 'prisma/dev.sqlite-wal' \
    --exclude 'prisma/dev.sqlite-shm' \
    --exclude '.env' \
    --exclude '.env.*' \
    --exclude '.asset-cache' \
    --exclude '.DS_Store' \
    --exclude '.shopify' \
    --exclude '.cursor' \
    --exclude '.gemini' \
    -e "ssh -p $SSH_PORT -i $SSH_KEY -o BatchMode=yes" \
    "$ROOT/" \
    "$REMOTE"
}

remote_file_differs() {
  local relative="$1"
  local local_file="$ROOT/$relative"
  if [ ! -f "$local_file" ]; then
    return 1
  fi
  if ! "${SSH[@]}" "cat \"\$HOME/apps/merchkit/$relative\"" 2>/dev/null | cmp -s - "$local_file"; then
    return 0
  fi
  return 1
}

maybe_install_deps() {
  if [ "$INSTALL_DEPS" = "1" ]; then
    return
  fi
  if remote_file_differs "package.json" || remote_file_differs "package-lock.json"; then
    echo "==> package.json or lockfile changed on VPS — will run npm ci"
    INSTALL_DEPS=1
  fi
}

ensure_node_modules() {
  if [ "$INSTALL_DEPS" = "1" ]; then
    return
  fi
  if ! "${SSH[@]}" "export NVM_DIR=\"\$HOME/.nvm\"; . \"\$NVM_DIR/nvm.sh\"; nvm use 22 >/dev/null; cd \"\$HOME/apps/merchkit\" && npm ls --depth=0 >/dev/null 2>&1"; then
    echo "==> node_modules missing a package.json dependency — will run npm ci"
    INSTALL_DEPS=1
  fi
}

remote_rebuild_restart() {
  echo "==> prisma + build + pm2 restart on VPS"
  "${SSH[@]}" "export INSTALL_DEPS=$INSTALL_DEPS; bash -s" <<'REMOTE'
set -euo pipefail
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 22
cd "$HOME/apps/merchkit"

if [ "$INSTALL_DEPS" = "1" ]; then
  npm ci
fi

npx prisma generate
node scripts/migrate-production.mjs

ASSETS="$HOME/apps/merchkit/build/client/assets"
KEEP="$HOME/apps/merchkit/.asset-cache"
mkdir -p "$KEEP"
if [ -d "$ASSETS" ]; then
  find "$ASSETS" -maxdepth 1 -type f -exec cp --update=none {} "$KEEP"/ \;
fi

npm run build

if [ -d "$ASSETS" ]; then
  find "$KEEP" -maxdepth 1 -type f -exec cp --update=none {} "$ASSETS"/ \;
  find "$ASSETS" -maxdepth 1 -type f -exec cp --update=none {} "$KEEP"/ \;
  find "$KEEP" -maxdepth 1 -type f -mtime +14 -delete
fi

ENV="$HOME/apps/merchkit/.env"
if [ ! -f "$ENV" ]; then
  echo "Missing $ENV" >&2
  exit 1
fi
if ! grep -q '^CONTROL_SESSION_SECRET=' "$ENV"; then
  echo "==> writing CONTROL_SESSION_SECRET (was missing)"
  python3 -c "import secrets; print('CONTROL_SESSION_SECRET=' + secrets.token_urlsafe(48))" >> "$ENV"
fi

if pm2 describe merchkit >/dev/null 2>&1; then
  pm2 restart merchkit
else
  pm2 start "$HOME/apps/merchkit/start.sh" --name merchkit
  pm2 save
fi

wait_http_200() {
  local url="$1"
  local label="$2"
  local code=""
  local i
  for i in $(seq 1 30); do
    code="$(curl -sI --max-time 5 -o /dev/null -w '%{http_code}' "$url" || true)"
    if [ "$code" = "200" ]; then
      echo "=== $label ==="
      curl -sI --max-time 10 "$url" | head -8
      return 0
    fi
    sleep 1
  done
  echo "=== $label failed (HTTP ${code:-none}) ===" >&2
  pm2 describe merchkit | sed -n '1,20p' || true
  echo "==== merchkit-error.log ====" >&2
  tail -n 40 "$HOME/.pm2/logs/merchkit-error.log" || true
  return 1
}

wait_http_200 "http://127.0.0.1:3050" "local :3050"
wait_http_200 "https://kit.gulfstore.com" "https://kit.gulfstore.com"
REMOTE
}

case "$MODE" in
  rsync) rsync_code ;;
  restart) remote_rebuild_restart ;;
  full)
    maybe_install_deps
    rsync_code
    ensure_node_modules
    remote_rebuild_restart
    ;;
esac

echo "==> done"
