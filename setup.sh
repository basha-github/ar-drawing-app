#!/usr/bin/env bash
# One-time setup and deploy for Magic Sheets (Mac / Linux):  bash setup.sh
set -e; cd "$(dirname "$0")"
echo "=== 1/5 Installing tools ==="; npm install
echo "=== 2/5 Checking your Neon database and creating tables ==="; npm run check-db
echo "=== 3/5 Signing in to Cloudflare (a browser window opens) ==="; npx wrangler login
echo "=== 4/5 Saving secrets on Cloudflare ==="
grep '^DATABASE_URL' .dev.vars | sed -E 's/^DATABASE_URL *= *"?([^"]*)"?.*/\1/' | npx wrangler secret put DATABASE_URL
echo "Choose your admin password (at least 8 characters):"; npx wrangler secret put ADMIN_PASSWORD
echo "=== 5/5 Publishing ==="; npx wrangler deploy
echo; echo "Done! Open the address shown above. Your secret admin page address is in ADMIN-ADDRESS.txt"
