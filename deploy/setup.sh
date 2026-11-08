#!/usr/bin/env bash
# Cài đặt & chạy Đấu Trường Triết Học trên Ubuntu.
# Cách dùng (đứng trong thư mục dự án):   bash deploy/setup.sh
# Chạy lại lần nữa khi cập nhật code — script sẽ cài lại thư viện và khởi động lại server.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"
echo "==> Thư mục dự án: $APP_DIR"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

# 1) Node.js 24 LTS (Node 20 đã hết hạn hỗ trợ)
need_node=1
if command -v node >/dev/null 2>&1; then
  major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$major" -ge 22 ]; then need_node=0; fi
fi
if [ "$need_node" = 1 ]; then
  echo "==> Cài Node.js 24…"
  curl -fsSL https://deb.nodesource.com/setup_24.x | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
fi
echo "==> Node $(node -v)"

# 2) PM2: giữ server luôn chạy, tự bật lại khi lỗi hoặc khi VPS khởi động lại
if ! command -v pm2 >/dev/null 2>&1; then
  echo "==> Cài PM2…"
  $SUDO npm install -g pm2
fi

# 3) Thư viện
echo "==> Cài thư viện…"
if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

# 4) File cấu hình .env (chỉ tạo lần đầu)
PORT="${PORT:-3000}"
if [ ! -f .env ]; then
  IP="$(curl -fsS --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
  KEY="$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')"
  cat > .env <<EOF
PORT=$PORT
HOST_KEY=$KEY
PUBLIC_URL=http://$IP:$PORT
MAX_PLAYERS=80
EOF
  echo "==> Đã tạo file .env"
fi
PORT="$(grep '^PORT=' .env | cut -d= -f2- || echo 3000)"
PUB="$(grep '^PUBLIC_URL=' .env | cut -d= -f2- || true)"
KEY="$(grep '^HOST_KEY=' .env | cut -d= -f2- || true)"
if [ -z "$PUB" ]; then PUB="http://$(hostname -I | awk '{print $1}'):$PORT"; fi

# 5) Mở cổng trên tường lửa ufw (nếu đang bật)
if command -v ufw >/dev/null 2>&1 && $SUDO ufw status | grep -q "Status: active"; then
  echo "==> Mở cổng $PORT trên ufw"
  $SUDO ufw allow "$PORT"/tcp
fi

# 5b) Oracle Cloud: image Ubuntu có sẵn luật iptables chặn mọi cổng trừ 22 → mở cổng game
if command -v iptables >/dev/null 2>&1; then
  RULES="$($SUDO iptables -S INPUT 2>/dev/null || true)"
  if [[ "$RULES" == *"-j REJECT"* ]] && ! $SUDO iptables -C INPUT -p tcp --dport "$PORT" -j ACCEPT 2>/dev/null; then
    echo "==> Mở cổng $PORT trên iptables"
    $SUDO iptables -I INPUT -p tcp --dport "$PORT" -j ACCEPT
    if command -v netfilter-persistent >/dev/null 2>&1; then
      $SUDO netfilter-persistent save >/dev/null 2>&1 || true
    fi
  fi
fi

# 6) Chạy bằng PM2
pm2 delete philo-arena >/dev/null 2>&1 || true
pm2 start server/index.js --name philo-arena --time
pm2 save
$SUDO env PATH="$PATH" pm2 startup systemd -u "$(whoami)" --hp "$HOME" >/dev/null 2>&1 || true

sleep 1
if curl -fsS --max-time 5 "http://localhost:$PORT/health" >/dev/null; then
  echo "==> Server đang chạy ✅"
else
  echo "⚠ Server chưa phản hồi — xem log: pm2 logs philo-arena"
fi

echo ""
echo "================================================="
echo "  Người chơi (mã QR) : $PUB/"
echo "  Máy chiếu (host)   : $PUB/host?key=$KEY"
echo "  Xem log            : pm2 logs philo-arena"
echo "  Khởi động lại      : pm2 restart philo-arena"
echo "================================================="
echo "⚠ Nhớ mở cổng TCP $PORT trong Firewall / Security Group của nhà cung cấp VPS."
