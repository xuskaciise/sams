#!/usr/bin/env bash
# Run on the VPS by the deploy workflow. Makes host nginx serve SAMS on the
# extra domains below, with a Let's Encrypt certificate. Safe to run on
# every deploy: an existing site file or certificate is left alone, and a
# failure here never stops the deploy (it only prints a warning).
set -uo pipefail
cd "$(dirname "$0")"

DOMAINS=(fect.siu.edu.so)

for d in "${DOMAINS[@]}"; do
  site="/etc/nginx/sites-available/$d"
  if [ ! -f "$site" ]; then
    echo "nginx: adding $d"
    cp "nginx/$d.conf" "$site"
    ln -sf "$site" "/etc/nginx/sites-enabled/$d"
    if nginx -t; then
      systemctl reload nginx
    else
      echo "WARNING: nginx config for $d is invalid — removed it again"
      rm -f "/etc/nginx/sites-enabled/$d" "$site"
      continue
    fi
  fi

  if [ ! -d "/etc/letsencrypt/live/$d" ]; then
    if command -v certbot >/dev/null; then
      echo "certbot: certificate for $d"
      certbot --nginx -d "$d" --non-interactive --agree-tos --redirect \
        --register-unsafely-without-email \
        || echo "WARNING: certificate for $d failed — the site works on http only for now"
    else
      echo "WARNING: certbot is not installed — $d works on http only"
    fi
  fi
done
exit 0
