# Merchkit production deploy

Live app: **https://kit.gulfstore.com**  
Server: `kit@serv.spacelink.us` (user `kit`, no sudo)  
App dir: `~/apps/merchkit`  
Process: pm2 `merchkit` on `127.0.0.1:3050`  
SSH key: `~/.ssh/kit_servspacelinkus`

One command from your Mac:

```bash
cd /Users/ezzat/Shopify/apps/merchkit
chmod +x scripts/deploy-live.sh
./scripts/deploy-live.sh
```

| Flag | What it does |
|---|---|
| (none) | rsync + prisma + build + `pm2 restart`. Runs `npm ci` automatically if `package.json` or the lockfile changed. |
| `--rsync-only` | copy files only |
| `--restart` | rebuild + restart, skip rsync |
| `--deps` | force `npm ci` even if those files look unchanged |

---

## Do it by hand

### 1. SSH in (optional check)

```bash
ssh -p 22 -i ~/.ssh/kit_servspacelinkus kit@serv.spacelink.us
```

### 2. Rsync code (from your Mac)

Never copy `node_modules`, `.git`, `build`, `.env`, or `prisma/dev.sqlite`. The live SQLite is the install database. Overwriting it wipes shops.

```bash
cd /Users/ezzat/Shopify/apps/merchkit

rsync -avz --delete \
  --exclude 'node_modules' \
  --exclude '.git' \
  --exclude '.cache' \
  --exclude 'build' \
  --exclude '.react-router' \
  --exclude 'prisma/dev.sqlite' \
  --exclude 'prisma/dev.sqlite-journal' \
  --exclude '.env' \
  --exclude '.env.*' \
  --exclude '.DS_Store' \
  --exclude '.shopify' \
  --exclude '.cursor' \
  --exclude '.gemini' \
  -e "ssh -p 22 -i ~/.ssh/kit_servspacelinkus -o BatchMode=yes" \
  ./ \
  kit@serv.spacelink.us:~/apps/merchkit/
```

### 3. Rebuild on the VPS

SSH, then:

```bash
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 22
cd "$HOME/apps/merchkit"
```

If `package.json` or `package-lock.json` changed:

```bash
npm ci
```

Always:

```bash
npx prisma generate
node scripts/migrate-production.mjs
npm run build
```

- `prisma generate` — refresh the Prisma client after schema/code changes  
- `scripts/migrate-production.mjs` — adopts the reviewed legacy baseline once, then applies ordered migrations. Do not use `db push` in production.  
- `npm run build` — writes `build/` (that folder is not rsynced)

### 4. Restart pm2

```bash
pm2 restart merchkit
pm2 status
pm2 logs merchkit --lines 50
```

If the process is missing (not just stopped):

```bash
pm2 start "$HOME/apps/merchkit/start.sh" --name merchkit
pm2 save
```

`start.sh` loads `~/apps/merchkit/.env`, sets `PORT=3050`, and serves `./build/server/index.js`. Do not edit `.env` on the server unless you intend to.

### 5. Confirm it is up

```bash
curl -sI --max-time 10 http://127.0.0.1:3050 | head
curl -sI --max-time 10 https://kit.gulfstore.com | head
```

Both should be `200`. Public URL is Apache → `127.0.0.1:3050`.

---

## Count installed shops

sqlite3 is not installed on the VPS. Use Python:

```bash
python3 - <<'PY'
import sqlite3
from pathlib import Path
con = sqlite3.connect(str(Path.home() / "apps/merchkit/prisma/dev.sqlite"))
cur = con.cursor()
print("shops:", cur.execute("SELECT COUNT(DISTINCT shop) FROM Session").fetchone()[0])
for shop, n in cur.execute("SELECT shop, COUNT(*) FROM Session GROUP BY shop ORDER BY shop"):
    print(shop, "sessions=", n)
con.close()
PY
```

---

## Do not

- Rsync `prisma/dev.sqlite` or `.env`
- `pm2 delete merchkit` unless you will start it again
- `git push` — production is rsync, not git on the server
- Force-push or skip hooks for this deploy
