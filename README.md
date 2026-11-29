# Reminders + Ma trận Eisenhower (PWA) — Nhắc việc tự động qua Zalo Bot

Ứng dụng nhắc việc cá nhân kiểu Apple Reminders kết hợp **Ma trận Eisenhower 4 ô** (`Q1 Làm ngay`, `Q2 Lên lịch`, `Q3 Ủy quyền`, `Q4 Để sau`), thiết kế tối ưu cho thao tác một tay trên điện thoại (PWA Offline-First với Dexie.js / IndexedDB) và gửi thông báo nhắc đúng giờ qua **Zalo Bot** từ **Cloudflare Worker + D1 + Cron Trigger** ngay cả khi điện thoại khóa hoặc đóng ứng dụng.

---

## 1. Tính năng nổi bật

- **Offline-First 100%**: Mọi thao tác xem, tạo, sửa, hoàn thành, đổi ô ma trận đều lưu trực tiếp vào IndexedDB (`RemindersEisenhowerDB`) và chạy mượt khi mất mạng.
- **Ma trận Eisenhower 2×2**: Nửa trên là 4 thẻ tổng quan Q1–Q4, chạm vào thẻ nào danh sách bên dưới trượt mượt sang ô đó; đổi ô nhanh bằng 1 chạm qua 4 chấm màu trên từng việc.
- **Bộ tách từ khóa tiếng Việt thông minh (Quick Add)**:
  - Tự nhận diện ngày (`hôm nay`, `mai`, `ngày mai`, `mốt`, `thứ 2..thứ 7`, `chủ nhật`, `dd/mm`, `dd/mm/yyyy`), giờ (`15h`, `15h30`, `3h chiều`, `8h tối`), ô (`!q1..!q4`, `!qt`, `!kc`), lặp lại (`hằng ngày`, `hằng tuần`, `hằng tháng`).
  - Hiển thị chip xem trước ngay dưới ô nhập — chạm vào chip để hủy tách và khôi phục từ gốc vào tiêu đề.
- **Nhắc việc đa mốc qua Zalo Bot**:
  - Hỗ trợ chọn nhiều mốc cho mỗi việc: **Trước 1 giờ (`60`)**, **Trước 30 phút (`30`)**, **Đúng giờ (`0`)**.
  - Việc cả ngày (`hasTime = false`) tự tính mốc theo `08:00` sáng giờ Việt Nam (`Asia/Ho_Chi_Minh`).
  - Tóm tắt buổi sáng `07:00` hằng ngày gửi danh sách việc hôm nay & quá hạn.

---

## 2. Chạy phát triển cục bộ (Local Development)

> **Lưu ý trên Windows PowerShell**: Nếu hệ thống chặn `npm.ps1`, hãy dùng `npm.cmd` và `npx.cmd`.

```powershell
# 1. Cài đặt dependencies cho PWA và Worker
npm.cmd install
cd worker
npm.cmd install
cd ..

# 2. Chạy bộ kiểm thử tự động (Vitest)
npm.cmd test
cd worker
npm.cmd test
cd ..

# 3. Khởi động dev server cho giao diện PWA
npm.cmd run dev
```

---

## 3. Triển khai Cloudflare Worker + D1 (Server gửi nhắc Zalo)

### Bước 3.1: Đăng nhập Wrangler & tạo cơ sở dữ liệu D1

```powershell
cd worker
npx.cmd wrangler login

# Tạo D1 database
npx.cmd wrangler d1 create baothuc-db
```

Copy giá trị `database_id` được in ra trên màn hình và dán vào file `worker/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "baothuc-db"
database_id = "<DÁN_DATABASE_ID_THẬT_VÀO_ĐÂY>"
```

Khởi tạo bảng D1 từ `schema.sql`:

```powershell
npx.cmd wrangler d1 execute baothuc-db --remote --file=schema.sql
```

### Bước 3.2: Cài đặt các biến bí mật (Secrets)

Bạn tuyệt đối **không** lưu token Zalo trong mã nguồn. Hãy nạp qua `wrangler secret put`:

```powershell
# 1. Token Zalo Bot (lấy từ trang quản trị Zalo Bot Platform)
npx.cmd wrangler secret put ZALO_BOT_TOKEN

# 2. Mật khẩu bảo vệ API giữa PWA và Worker (tự đặt chuỗi mạnh, vd 32 ký tự)
npx.cmd wrangler secret put APP_SECRET

# 3. Secret xác thực Webhook từ Zalo (8-256 ký tự chữ/số)
npx.cmd wrangler secret put ZALO_WEBHOOK_SECRET
```

### Bước 3.3: Deploy Worker

```powershell
npx.cmd wrangler deploy
```

Sau khi deploy xong, Wrangler sẽ in ra URL của Worker, ví dụ:
`https://baothuc-zalo-worker.<ten-ban>.workers.dev`

---

## 4. Triển khai giao diện PWA lên Cloudflare Pages

1. Đẩy mã nguồn lên GitHub repository của bạn.
2. Vào **Cloudflare Dashboard › Workers & Pages › Create › Pages › Connect to Git**.
3. Chọn cấu hình build:
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Sau khi có domain Cloudflare Pages (ví dụ `https://baothuc.pages.dev`), cập nhật `ALLOWED_ORIGIN` trong `worker/wrangler.toml` thành URL Pages của bạn (hoặc giữ `*` khi thử nghiệm) rồi chạy lại `npx.cmd wrangler deploy`.

---

## 5. Liên kết Zalo Bot & Kiểm thử End-to-End

### Cách 1: Ngay trên giao diện ứng dụng

1. Mở ứng dụng PWA trên điện thoại hoặc trình duyệt, chạm vào nút trạng thái **Zalo** (hoặc biểu tượng bánh răng **Cài đặt**) ở góc phải thanh tiêu đề.
2. Nhập **URL Worker** và mật khẩu **`APP_SECRET`**, sau đó bấm **Lưu & kiểm tra**.
3. Hệ thống tự động kiểm tra 6 bước và tự đăng ký Webhook Zalo (`POST /api/setup`).
4. Mở ứng dụng **Zalo**, tìm Bot của bạn và **nhắn một tin bất kỳ** (ví dụ: `Xin chào`).
   - Bot sẽ phản hồi ngay: `✅ Đã liên kết với Reminders...`
   - Giao diện Cài đặt trong app tự làm mới mỗi 3 giây và chuyển sang trạng thái **🟢 Zalo (Đã liên kết)**.
5. Bấm **Gửi thử** để nhận tin nhắn Zalo tức thì, hoặc bấm **Thử nhắc hẹn giờ (sau 2 phút)** để kiểm tra Cron Trigger tự động gửi tin.

### Cách 2: Chạy kịch bản Smoke Test bằng dòng lệnh

Sau khi đã liên kết Zalo, bạn có thể chạy script kiểm thử tự động từ máy tính:

```powershell
$env:WORKER_URL="https://baothuc-zalo-worker.<ten-ban>.workers.dev"
$env:APP_SECRET="<mat-khau-app-secret-cua-ban>"

# Kiểm tra trạng thái + gửi tin thử ngay
node worker/scripts/smoke.mjs

# Kiểm tra cả luồng Cron hẹn giờ tự động (chờ tối đa ~3 phút)
node worker/scripts/smoke.mjs --scheduled
```

---

## 6. Giới hạn ngoài tầm kiểm soát cần lưu ý

- **Sự cố / bảo trì từ phía Zalo Bot Platform**: Các lỗi tạm thời (`403`, `503`, mạng chập chờn) sẽ được Worker giữ ở trạng thái `pending` và tự động thử lại ở các phút kế tiếp trong vòng 24 giờ.
- **Hạn mức tin nhắn tháng của gói Zalo Bot (`429`)**: Khi vượt hạn mức của Zalo, Worker đánh dấu lỗi và hiển thị cảnh báo **🔴 Lỗi Zalo** trên thanh tiêu đề.
- **Độ trễ Cron Cloudflare**: Cron Trigger (`* * * * *`) chạy mỗi phút nên thời điểm nhận tin Zalo có thể lệch vài chục giây so với giây `00`.
