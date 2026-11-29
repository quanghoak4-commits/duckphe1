#!/usr/bin/env bash
# Cài Azure Key Manager lên Ubuntu: tự cài Docker, tạo cấu hình, bật HTTPS và chạy web.
# Cách dùng (trên server):  sudo bash install.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

if [ "$(id -u)" -ne 0 ]; then echo "Hãy chạy bằng sudo: sudo bash install.sh"; exit 1; fi

echo "==> Kiểm tra Docker"
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y && apt-get install -y ca-certificates curl
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

if [ ! -f .env ]; then
  echo
  read -rp "Domain của web (ví dụ keys.tenban.com): " DOMAIN
  read -rp "Email đăng nhập admin: " ADMIN_EMAIL
  while true; do
    read -rsp "Mật khẩu admin (ít nhất 8 ký tự): " ADMIN_PASSWORD; echo
    [ ${#ADMIN_PASSWORD} -ge 8 ] && break
    echo "Mật khẩu quá ngắn, nhập lại."
  done
  APP_SECRET="$(openssl rand -base64 32)"
  umask 077
  cat > .env <<ENV
DOMAIN=${DOMAIN}
APP_SECRET=${APP_SECRET}
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASSWORD}
REFRESH_INTERVAL_MINUTES=60
PROBE_TPM=false
ENV
  echo "==> Đã tạo file .env (giữ kỹ file này, mất APP_SECRET sẽ không đọc lại được key đã lưu)"
fi

mkdir -p data && chown 1000:1000 data

echo "==> Mở cổng 80/443 nếu đang bật tường lửa ufw"
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
fi

echo "==> Build và chạy (lần đầu mất vài phút)"
docker compose up -d --build

DOMAIN_SET="$(grep ^DOMAIN= .env | cut -d= -f2)"
IP="$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')"
echo
echo "Xong! Mở https://${DOMAIN_SET}"
echo "Nhớ trỏ bản ghi DNS loại A của ${DOMAIN_SET} về IP ${IP} (HTTPS chỉ chạy khi DNS đã trỏ đúng)."
echo "Cập nhật phiên bản mới:  sudo bash update.sh"
