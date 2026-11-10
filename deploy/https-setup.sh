#!/usr/bin/env bash
# Bật HTTPS cho game bằng Caddy (tự xin & tự gia hạn chứng chỉ Let's Encrypt).
# Trước khi chạy:
#   1. Bản ghi A của tên miền đã trỏ về IP public của VPS.
#   2. Cổng TCP 80 và 443 đã mở trong Security List (Oracle Cloud) / Security Group của VPS.
# Cách dùng (trên VPS, đứng trong thư mục dự án):   bash deploy/https-setup.sh game-fun.me
# Chạy lại bao nhiêu lần cũng được.  SKIP_DNS_CHECK=true -> bỏ qua bước kiểm tra DNS.
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "Cách dùng: bash deploy/https-setup.sh tenmien.com"
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

PORT="$(grep '^PORT=' .env 2>/dev/null | cut -d= -f2- || true)"
PORT="${PORT:-3000}"

resolve() { getent ahostsv4 "$1" 2>/dev/null | awk 'NR==1{print $1}' || true; }

# 1) Tên miền đã trỏ đúng về VPS chưa? (sai thì Let's Encrypt sẽ từ chối cấp chứng chỉ)
MY_IP="$(curl -fsS --max-time 5 https://api.ipify.org || true)"
if [ "${SKIP_DNS_CHECK:-false}" != "true" ] && [ -n "$MY_IP" ]; then
  GOT="$(resolve "$DOMAIN")"
  if [ "$GOT" != "$MY_IP" ]; then
    echo "⚠ $DOMAIN đang trỏ về '${GOT:-(chưa có)}', còn IP của VPS là $MY_IP."
    echo "  Vào Namecheap → Domain List → Manage → Advanced DNS, đặt bản ghi A (Host @) = $MY_IP."
    echo "  Đợi vài phút cho DNS cập nhật rồi chạy lại script."
    exit 1
  fi
  echo "==> DNS OK: $DOMAIN → $MY_IP"
fi

# 2) Cài Caddy từ kho chính thức
if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Cài Caddy…"
  # Không hiện bảng hỏi "Which services should be restarted?" (needrestart) giữa chừng
  APT="$SUDO env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get"
  $SUDO apt-get update -qq
  $APT install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | $SUDO gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    | $SUDO tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  $SUDO chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  $SUDO apt-get update -qq
  $APT install -y -qq caddy
fi
echo "==> $(caddy version | head -1)"

# 3) Mở cổng 80/443 trên tường lửa trong máy
if command -v ufw >/dev/null 2>&1 && $SUDO ufw status | grep -q "Status: active"; then
  $SUDO ufw allow 80/tcp >/dev/null
  $SUDO ufw allow 443/tcp >/dev/null
fi
# Oracle Cloud: image Ubuntu có sẵn luật iptables chặn mọi cổng trừ 22
if command -v iptables >/dev/null 2>&1; then
  RULES="$($SUDO iptables -S INPUT 2>/dev/null || true)"
  if [[ "$RULES" == *"-j REJECT"* ]]; then
    for p in 80 443; do
      if ! $SUDO iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null; then
        echo "==> Mở cổng $p trên iptables"
        $SUDO iptables -I INPUT -p tcp --dport "$p" -j ACCEPT
      fi
    done
    if command -v netfilter-persistent >/dev/null 2>&1; then
      $SUDO netfilter-persistent save >/dev/null 2>&1 || true
    fi
  fi
fi

# 4) Caddyfile: HTTPS cho tên miền, chuyển tiếp về game (Caddy tự lo WebSocket của Socket.IO)
CADDYFILE="$(mktemp)"
cat > "$CADDYFILE" <<EOF
$DOMAIN {
	reverse_proxy localhost:$PORT
}
EOF
# Nếu www.<tên miền> cũng trỏ về VPS thì chuyển hướng nó về tên miền chính
if [ -n "$MY_IP" ] && [ "$(resolve "www.$DOMAIN")" = "$MY_IP" ]; then
  cat >> "$CADDYFILE" <<EOF

www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}
EOF
fi
if ! OUT="$($SUDO caddy validate --config "$CADDYFILE" --adapter caddyfile 2>&1)"; then
  echo "$OUT"; echo "⚠ Caddyfile không hợp lệ"; rm -f "$CADDYFILE"; exit 1
fi
$SUDO cp "$CADDYFILE" /etc/caddy/Caddyfile
$SUDO chmod 644 /etc/caddy/Caddyfile
rm -f "$CADDYFILE"
$SUDO systemctl enable --now caddy >/dev/null 2>&1
$SUDO systemctl reload caddy
echo "==> Đã cấu hình Caddy:"
sed 's/^/    /' /etc/caddy/Caddyfile

# 5) Mã QR trỏ về link https
if [ -f .env ]; then
  if grep -q '^PUBLIC_URL=' .env; then
    sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=https://$DOMAIN|" .env
  else
    echo "PUBLIC_URL=https://$DOMAIN" >> .env
  fi
  echo "==> .env: PUBLIC_URL=https://$DOMAIN"
  if command -v pm2 >/dev/null 2>&1 && pm2 describe philo-arena >/dev/null 2>&1; then
    pm2 restart philo-arena >/dev/null
    pm2 save >/dev/null
  fi
fi

# 6) Đợi Caddy xin chứng chỉ rồi kiểm tra
echo "==> Đang xin chứng chỉ HTTPS (thường mất 5–30 giây)…"
for _ in $(seq 1 30); do
  if curl -fsS --max-time 5 "https://$DOMAIN/health" >/dev/null 2>&1; then
    KEY="$(grep '^HOST_KEY=' .env 2>/dev/null | cut -d= -f2- || true)"
    echo ""
    echo "================================================="
    echo "  HTTPS đã chạy ✅"
    echo "  Người chơi (mã QR) : https://$DOMAIN/"
    echo "  Máy chiếu (host)   : https://$DOMAIN/host?key=$KEY"
    echo "================================================="
    exit 0
  fi
  sleep 2
done

echo "⚠ Chưa truy cập được https://$DOMAIN — xem log Caddy:"
$SUDO journalctl -u caddy -n 30 --no-pager || true
echo ""
echo "Thường do: cổng 80/443 chưa mở trong Security List của VPS, hoặc DNS chưa cập nhật xong."
exit 1
