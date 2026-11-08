#!/usr/bin/env bash
# Chạy trên VPS — GitHub Actions gọi script này sau khi đồng bộ code lên.
# Lần đầu (chưa có PM2 / .env) sẽ tự chạy setup.sh để cài đặt đầy đủ.
#   FORCE=true  -> deploy kể cả khi đang có trận (sẽ cắt ngang trận!)
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

if ! command -v pm2 >/dev/null 2>&1 || [ ! -f .env ]; then
  echo "==> Lần deploy đầu tiên — chạy cài đặt đầy đủ"
  exec bash deploy/setup.sh
fi

PORT="$(grep '^PORT=' .env | cut -d= -f2- || true)"
PORT="${PORT:-3000}"

# Không cắt ngang trận đang diễn ra
STATE="$(curl -fsS --max-time 3 "http://localhost:$PORT/health" 2>/dev/null | sed -n 's/.*"state":"\([a-z]*\)".*/\1/p' || true)"
if [ "$STATE" = "playing" ] && [ "${FORCE:-false}" != "true" ]; then
  echo "::error::Đang có trận diễn ra — huỷ deploy để không cắt ngang. Chạy lại khi trận kết thúc (hoặc chạy workflow thủ công với force=true)."
  exit 1
fi

# Chỉ cài lại thư viện khi package-lock.json thay đổi
HASH="$(sha256sum package-lock.json | cut -d' ' -f1)"
if [ ! -d node_modules ] || [ "$(cat node_modules/.deploy-hash 2>/dev/null || true)" != "$HASH" ]; then
  echo "==> Cài thư viện"
  npm ci --omit=dev --no-audit --no-fund
  echo "$HASH" > node_modules/.deploy-hash
else
  echo "==> Thư viện không đổi — bỏ qua npm ci"
fi

echo "==> Khởi động lại server"
if pm2 describe philo-arena >/dev/null 2>&1; then
  pm2 restart philo-arena --update-env >/dev/null
else
  pm2 start server/index.js --name philo-arena --time >/dev/null
fi
pm2 save >/dev/null

for _ in $(seq 1 20); do
  if HEALTH="$(curl -fsS --max-time 2 "http://localhost:$PORT/health" 2>/dev/null)"; then
    echo "==> Server đang chạy ✅  $HEALTH"
    exit 0
  fi
  sleep 1
done
echo "::error::Server không phản hồi sau khi khởi động lại"
pm2 logs philo-arena --lines 40 --nostream || true
exit 1
