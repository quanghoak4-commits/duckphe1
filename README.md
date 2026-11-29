# Azure Key Manager

Web quản lý API key Azure AI Foundry (GPT + Claude): chi phí theo key / theo bàn (website), thực nhận theo giá bàn và tỉ giá,
nhiều tài khoản Azure, tạo resource và triển khai model ngay trên web, bot Telegram.

## Cài lên Ubuntu
```bash
git clone <repo> /opt/azure-key-manager
cd /opt/azure-key-manager
sudo bash install.sh      # tự cài Docker, hỏi domain + tài khoản admin, bật HTTPS (Caddy)
```
Trỏ bản ghi DNS loại A của domain về IP server. Cập nhật bản mới: `sudo bash update.sh`.

Dữ liệu nằm trong `data/app.db` (SQLite). File `.env` chứa `APP_SECRET` dùng để mã hoá key: **giữ kỹ, không đổi**.

## Chạy thử trên máy
```bash
cp .env.example .env   # điền APP_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm install && npm run dev
```

## Cấu trúc
- `lib/azure.ts` – gọi Azure (data plane, ARM, Monitor, Cost Management)
- `lib/azureAuth.ts` – đăng nhập tài khoản Microsoft (device code), token từng tài khoản
- `lib/azureManage.ts` – tạo resource, triển khai model, danh sách model theo region
- `lib/refresh.ts` – cập nhật định kỳ trạng thái key, region, chi phí theo ngày
- `lib/costs.ts`, `lib/sites.ts` – chi phí hôm nay/tổng/theo giờ, bàn, thực nhận
- `lib/telegram.ts` – bot Telegram (long polling, báo cáo hằng ngày, cảnh báo key lỗi)
- `lib/db.ts` – SQLite + migration (thêm tính năng: thêm migration mới vào cuối)
