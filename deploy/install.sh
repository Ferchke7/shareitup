#!/usr/bin/env bash
set -euo pipefail

# One-command self-host installer for ShareItUp
DOMAIN="${1:-progress.duda.uz}"
echo "==> Configuring ShareItUp for domain: ${DOMAIN}"

if [ ! -f .env ]; then
  PG_PASS="$(openssl rand -hex 16 2>/dev/null || head -c 24 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9')"
  INT_SEC="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9')"
  cat > .env <<EOF
DOMAIN=${DOMAIN}
APP_URL=https://${DOMAIN}
POSTGRES_USER=shareitup
POSTGRES_PASSWORD=${PG_PASS}
POSTGRES_DB=shareitup
INTERNAL_SECRET=${INT_SEC}
SESSION_COOKIE_SECURE=true
APP_PORT=8080
EOF
  echo "==> Generated .env with secure random credentials"
fi

echo "==> Building and starting ShareItUp microservices..."
docker compose --profile tls up -d --build
echo "==> Done! ShareItUp is live at https://${DOMAIN}"
