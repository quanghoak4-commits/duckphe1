#!/usr/bin/env bash
# Lấy code mới nhất và chạy lại. Dữ liệu trong thư mục data/ được giữ nguyên.
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
echo "Đã cập nhật."
