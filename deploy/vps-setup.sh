#!/usr/bin/env bash
# Woopay — one-shot setup for an Ubuntu/Debian VPS.
# Usage (as root):  curl -fsSL https://raw.githubusercontent.com/datb2206-wq/Woopay/main/deploy/vps-setup.sh | bash
# Re-running it is safe: it updates the site and the web server config.
set -euo pipefail

DOMAIN="${DOMAIN:-woopay.shop}"
REPO="${REPO:-https://github.com/datb2206-wq/Woopay.git}"
DIR="/var/www/woopay"

if [ "$(id -u)" -ne 0 ]; then echo "Please run as root (or with sudo)."; exit 1; fi
if ! command -v apt-get >/dev/null; then echo "This script supports Ubuntu/Debian (apt) only."; exit 1; fi

echo "==> Checking ports 80/443"
BUSY=$(ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' | grep -v nginx || true)
if [ -n "$BUSY" ]; then
  echo "Another program (not nginx) is already using port 80/443:"; echo "$BUSY"
  echo "Stop it or put Woopay behind it, then run this script again. Nothing was changed."; exit 1
fi

echo "==> Installing nginx, git, openssl"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq nginx git openssl cron iproute2 >/dev/null

echo "==> Getting the site from GitHub"
if [ -d "$DIR/.git" ]; then git -C "$DIR" fetch -q origin main && git -C "$DIR" reset -q --hard origin/main
else rm -rf "$DIR"; git clone -q --depth 1 "$REPO" "$DIR"; fi
chown -R www-data:www-data "$DIR"

echo "==> Certificate for the Cloudflare → server connection"
SSL=/etc/ssl/woopay; mkdir -p "$SSL"
if [ ! -s "$SSL/origin.crt" ]; then
  openssl req -x509 -nodes -newkey rsa:2048 -days 3650 -subj "/CN=$DOMAIN" \
    -addext "subjectAltName=DNS:$DOMAIN,DNS:www.$DOMAIN" \
    -keyout "$SSL/origin.key" -out "$SSL/origin.crt" 2>/dev/null
  chmod 600 "$SSL/origin.key"
fi

echo "==> nginx config"
cat > /etc/nginx/sites-available/woopay <<NGINX
server {
  listen 80;
  listen [::]:80;
  server_name $DOMAIN www.$DOMAIN;
  location /.well-known/acme-challenge/ { root $DIR; }
  location / { return 301 https://$DOMAIN\$request_uri; }
}
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  http2 on;
  server_name $DOMAIN www.$DOMAIN;
  ssl_certificate     $SSL/origin.crt;
  ssl_certificate_key $SSL/origin.key;
  root $DIR;
  index index.html;

  if (\$host = www.$DOMAIN) { return 301 https://$DOMAIN\$request_uri; }

  add_header X-Content-Type-Options nosniff always;
  add_header X-Frame-Options SAMEORIGIN always;
  add_header Referrer-Policy strict-origin-when-cross-origin always;
  add_header Permissions-Policy "camera=(self), microphone=(), geolocation=()" always;

  # never serve repository internals or source folders
  location ~ /\.            { deny all; return 404; }
  location ^~ /deploy/      { deny all; return 404; }
  location ^~ /src-live/    { deny all; return 404; }
  location = /README.md     { return 404; }

  location ~* \.html?\$     { add_header Cache-Control "no-cache" always; add_header X-Content-Type-Options nosniff always; add_header X-Frame-Options SAMEORIGIN always; try_files \$uri =404; }
  location = /supabase/schema.sql { default_type text/plain; add_header Cache-Control "no-cache"; }
  location / { try_files \$uri \$uri/ /index.html; }
}
NGINX
ln -sf /etc/nginx/sites-available/woopay /etc/nginx/sites-enabled/woopay
# remove only the stock nginx welcome site, never another website already on this server
if [ -L /etc/nginx/sites-enabled/default ] && grep -q "server_name _;" /etc/nginx/sites-available/default 2>/dev/null \
   && grep -q "root /var/www/html;" /etc/nginx/sites-available/default 2>/dev/null; then rm -f /etc/nginx/sites-enabled/default; fi
# older nginx (<1.25) does not know "http2 on;" — fall back to the old syntax
if ! nginx -t >/dev/null 2>&1; then
  sed -i 's/^  http2 on;$//; s/listen 443 ssl;/listen 443 ssl http2;/; s/listen \[::\]:443 ssl;/listen [::]:443 ssl http2;/' /etc/nginx/sites-available/woopay
fi
nginx -t
systemctl enable --now nginx >/dev/null 2>&1 || true
systemctl reload nginx

echo "==> Firewall"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi

echo "==> Auto-update from GitHub every 5 minutes"
cat > /usr/local/bin/woopay-update <<UPD
#!/bin/sh
cd $DIR && git fetch -q origin main && git reset -q --hard origin/main && chown -R www-data:www-data $DIR
UPD
chmod +x /usr/local/bin/woopay-update
( crontab -l 2>/dev/null | grep -v woopay-update; echo "*/5 * * * * /usr/local/bin/woopay-update >/dev/null 2>&1" ) | crontab -
systemctl enable --now cron >/dev/null 2>&1 || true

echo
echo "Done. Site files: $DIR"
echo "Local check: $(curl -sk -o /dev/null -w '%{http_code}' -H "Host: $DOMAIN" https://127.0.0.1/) (200 means OK)"
echo "In Cloudflare set SSL/TLS mode to: Full"
