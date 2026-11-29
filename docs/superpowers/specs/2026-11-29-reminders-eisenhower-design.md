# Thiết kế: Reminders + Ma trận Eisenhower (PWA) nhắc qua Zalo Bot

Ngày: 2026-11-29 · Trạng thái: chờ duyệt

## 1. Mục đích & lý do

Một ứng dụng nhắc việc kiểu Apple Reminders cho **một người dùng duy nhất** (chủ repo), dùng trên điện thoại bằng một tay, kết hợp Ma trận Eisenhower để biết việc nào làm trước. App phải dùng được khi mất mạng; **mọi thông báo nhắc nhở được gửi qua Zalo Bot** của người dùng (đã có token) để nhắc đúng giờ cả khi điện thoại khóa / app đóng.

## 2. Mục tiêu

- PWA cài ra màn hình chính (iOS Safari, Android Chrome), chạy offline 100% cho thao tác dữ liệu.
- Ma trận 4 ô (Q1 Làm ngay – đỏ, Q2 Lên lịch – xanh dương, Q3 Ủy quyền – vàng cam, Q4 Để sau – xám), đổi ô bằng 1 chạm.
- Smart lists: Hôm nay (hôm nay + quá hạn, chưa xong), Lịch trình (có ngày, nhóm theo ngày), Tất cả (chưa xong, nhóm theo List).
- Quick Add bottom sheet có bộ tách từ khóa tiếng Việt + nút nhanh [Hôm nay] [Ngày mai] [Quan trọng] [Khẩn cấp].
- Nhắc việc qua Zalo Bot, do server (Cloudflare Worker) gửi đúng giờ.
- Deploy: GitHub + Cloudflare Pages (frontend) + Cloudflare Worker (API/cron).

## 3. Không làm (non-goals)

- Nhiều người dùng, đăng nhập, tài khoản.
- Đồng bộ dữ liệu đầy đủ hai chiều giữa nhiều thiết bị (server chỉ giữ lịch nhắc, không phải nguồn dữ liệu chính).
- Thông báo trình duyệt (Notification API / Web Push) — thay hoàn toàn bằng Zalo.
- Kéo-thả sắp xếp thủ công (trường `quadrantSortOrder` vẫn được lưu và dùng để sắp xếp; việc mới thêm vào cuối ô).
- Quy tắc lặp phức tạp (chỉ: hằng ngày, hằng tuần, hằng tháng).

## 4. Anti-goals (coi là thất bại dù “chạy được”)

- Token Zalo Bot xuất hiện trong mã frontend, repo git, hoặc chat.
- API Worker ai cũng gọi được (bị spam tin nhắn Zalo).
- App không mở được / không thêm được việc khi mất mạng.
- Gửi trùng lặp nhiều tin cho cùng một lần nhắc, hoặc xả hàng loạt tin cũ sau khi Worker ngừng một thời gian.

## 5. Ràng buộc

- Stack (người dùng chọn): React + Vite + TypeScript, Tailwind CSS (`100dvh`, dark mode theo hệ thống), `lucide-react`, `dexie`, `vite-plugin-pwa`.
- `public/_redirects` = `/* /index.html 200`.
- Máy dev: Windows, Node 26; PowerShell chặn `npm.ps1` → hướng dẫn dùng `npm.cmd` hoặc đổi ExecutionPolicy.
- Múi giờ người dùng: `Asia/Ho_Chi_Minh`.
- Zalo Bot API: `POST https://bot-api.zaloplatforms.com/bot<TOKEN>/sendMessage` body `{chat_id, text}` (text ≤ 2000 ký tự); `getUpdates` để đọc tin người dùng gửi tới bot.

## 6. Các hướng đã cân nhắc

| Hướng | Ưu | Nhược | Kết luận |
|---|---|---|---|
| **A. Pages (PWA) + Worker riêng (D1 + Cron Trigger mỗi phút)** | Nhắc đúng giờ khi app đóng; token nằm ở server; miễn phí, cùng Cloudflare | Thêm 1 thành phần deploy; tiêu đề việc có hẹn giờ được lưu trên Cloudflare | **Chọn** |
| B. Gọi Zalo API trực tiếp từ trình duyệt | Không cần server | Lộ token; chỉ chạy khi app mở; có thể bị CORS | Loại |
| C. Pages Functions | Chung một project | Pages Functions không có Cron Trigger → vẫn cần Worker | Loại |

Người dùng đã chọn: gửi toàn bộ thông báo qua Zalo; một người dùng.

## 7. Kiến trúc

```
baothuc/
├── (root)  PWA: Vite + React + TS  → Cloudflare Pages
└── worker/ Cloudflare Worker + D1 → API + cron gửi Zalo
```

```mermaid
flowchart LR
  App["PWA (Dexie, offline)"] -- "khi online: PUT /api/reminders (Bearer APP_SECRET)" --> W["Worker"]
  W --> D1[("D1: reminders, alerts, settings")]
  Cron["Cron mỗi phút"] --> W
  W -- "sendMessage" --> Z["Zalo Bot API"]
  Z -- "webhook: tin người dùng (liên kết, /status)" --> W
```

### 7.1 Dữ liệu cục bộ (Dexie `RemindersEisenhowerDB`)

- `lists`: `id` (UUID, `crypto.randomUUID()`), `title`, `colorHex`, `iconName`, `sortOrder`, `updatedAt`, `deletedAt`.
- `reminders`: đúng các trường trong yêu cầu (`id, listId, title, notes?, dueDate?, hasTime, isCompleted, completedAt?, isImportant, isUrgent, quadrantSortOrder, rrule?, updatedAt, deletedAt`) **+ `syncedAt?`** (ISO; *quyết định của builder*) để biết bản ghi nào cần đẩy lên Worker (`updatedAt > syncedAt`) **+ `alertOffsets: number[]`** — các mốc nhắc Zalo tính bằng phút trước giờ hẹn, chọn nhiều được trong `{60, 30, 0}` (60 = trước 1 giờ, 30 = trước 30 phút, 0 = đúng giờ). Mặc định `[0]`. Mảng rỗng = không nhắc Zalo.
- Bảng phụ `settings` (key/value) cho: `apiBaseUrl`, `appSecret`, cờ đã seed.
- Xóa = soft delete (`deletedAt`); mọi truy vấn lọc `deletedAt` rỗng.
- Seed lần đầu: List "Cá nhân" + 4 lời nhắc mẫu, mỗi ô Q1–Q4 một việc.

### 7.2 Logic nghiệp vụ

- **Ô ma trận** suy ra từ (`isImportant`, `isUrgent`). Đổi ô = set 2 cờ + đặt `quadrantSortOrder` cuối ô mới.
- **Tự động khẩn cấp:** khi tạo/sửa mà `dueDate` nằm trong 24h tới (hoặc đã quá hạn) → bật `isUrgent = true` mặc định trong form (người dùng tắt được). Không tự đổi ngầm về sau.
- **Lặp lại:** `rrule` ∈ `FREQ=DAILY | FREQ=WEEKLY | FREQ=MONTHLY`. Khi đánh dấu xong một việc lặp → tạo bản ghi mới cùng nội dung/ô với `dueDate` kế tiếp (tháng: giữ ngày, kẹp về ngày cuối tháng nếu thiếu).
- **Giờ hẹn (`dueAt`):** `hasTime = true` → đúng `dueDate`; cả ngày → **08:00 giờ VN** của ngày đó (*quyết định của builder*).
- **Mốc nhắc Zalo:** với mỗi offset trong `alertOffsets` → một lần gửi lúc `dueAt − offset`. Việc lặp: bản kế tiếp giữ nguyên `alertOffsets`.

### 7.3 Bộ tách từ khóa tiếng Việt (Quick Add)

Nhận diện và **xóa khỏi tiêu đề**:
- Ngày: `hôm nay`, `nay`, `mai`/`ngày mai`, `mốt`/`ngày kia`, `thứ 2..thứ 7`, `chủ nhật`/`cn` (lần tới gần nhất), `dd/mm`, `dd/mm/yyyy`.
- Giờ: `15h`, `15h30`, `15:30`, `3h chiều`, `9h sáng`, `8h tối` → `hasTime = true`. Có giờ mà không có ngày → hôm nay (nếu giờ đã qua → ngày mai).
- Ô: `!q1..!q4`; cờ `!qt` (quan trọng), `!kc` (khẩn cấp).
- Lặp: `hằng ngày`/`mỗi ngày`, `hằng tuần`/`mỗi tuần`, `hằng tháng`/`mỗi tháng`.
- Không phân biệt hoa thường; chấp nhận cả gõ không dấu cho từ khóa ngày (`hom nay`, `ngay mai`).
- Hiển thị “chip” xem trước kết quả tách ngay dưới ô nhập.

### 7.4 Worker (`worker/`)

- **Bí mật** (`wrangler secret put`): `ZALO_BOT_TOKEN`, `APP_SECRET`, `ZALO_WEBHOOK_SECRET` (8–256 ký tự). Biến thường: `ALLOWED_ORIGIN` (URL Pages).
- **D1:**
  - `reminders(id PK, title, due_at, quadrant, is_completed, deleted_at, updated_at)`
  - `alerts(id PK = "<reminderId>:<offset>", reminder_id, offset_min, notify_at, notified_at, status)` — một dòng cho mỗi mốc nhắc; `status ∈ pending | sending | sent | skipped | failed`, kèm `attempts`, `last_error`.
  - `settings(key PK, value)` lưu `chat_id` và trạng thái.
- **API** (yêu cầu `Authorization: Bearer APP_SECRET`, CORS chỉ cho `ALLOWED_ORIGIN`):
  - `PUT /api/reminders` — upsert theo lô `[{id, title, dueAt|null, alertOffsets, quadrant, isCompleted, deletedAt, updatedAt}]`. Bỏ qua bản ghi cũ hơn (`updatedAt` nhỏ hơn bản trên server). Khi `dueAt` hoặc `alertOffsets` đổi → tạo lại các dòng `alerts` của việc đó (giữ dòng `sent` nếu `notify_at` không đổi để không gửi trùng). Mốc trước giờ (60/30) mà lúc upsert đã qua → `skipped` (không gửi bù); mốc đúng giờ theo luật bù 24h của cron.
  - `POST /api/setup` — gọi `setWebhook` với `url = <Worker>/zalo/webhook` và `secret_token = ZALO_WEBHOOK_SECRET`; trả về nguyên trường `verification` (`outcome`, `hint`) của Zalo. App tự gọi khi `GET /api/status` thấy webhook chưa trỏ đúng URL (qua `getWebhookInfo`); cũng có nút bấm tay.
  - `POST /zalo/webhook` (không dùng Bearer; xác thực bằng header `X-Bot-Api-Secret-Token` = `ZALO_WEBHOOK_SECRET`, sai → 403). Luôn trả 200 nhanh. Xử lý:
    - Chưa liên kết → tin nhắn văn bản đầu tiên tự **liên kết**: lưu `chat.id`, `from.display_name`, thời điểm; bot trả lời “✅ Đã liên kết với Reminders”.
    - Đã liên kết, tin từ đúng `chat_id` → lệnh: `/status` (số mốc đang chờ + 3 mốc sắp tới), `/test` (trả lời ngay), còn lại → trả lời gợi ý lệnh.
    - Tin từ `chat_id` khác → bỏ qua (bot riêng tư, một người dùng).
  - (Bỏ `POST /api/link` dùng `getUpdates`: theo tài liệu Zalo, `getUpdates` loại trừ với Webhook và chỉ nên dùng khi phát triển.)
  - `POST /api/test` — body `{text?}`; gửi tin thử “✅ Tin thử từ Reminders lúc HH:mm:ss” (hoặc nội dung người dùng gõ) tới `chat_id` đã liên kết. Trả về `{ok, sentAt, zaloResponse | error}` — lỗi Zalo được trả nguyên văn (mã + mô tả) để hiển thị.
  - `GET /api/status` — trả về: `worker: ok`, `bot` (`getMe`: hợp lệ/không + `account_name`), `webhook` (`getWebhookInfo`: URL có đúng Worker không), `linked` (có `chat_id` chưa + `display_name` + thời điểm liên kết), `pending` (số mốc đang chờ), `next` (mốc sắp tới), `lastSend` (thời điểm + kết quả + mã lỗi Zalo lần gửi gần nhất, kể cả cron), `lastCronAt`, `failedCount`.
  - `POST /api/unlink` — xóa `chat_id` (để liên kết lại tài khoản khác).
  - `POST /api/test-scheduled` — chèn thẳng vào D1 một việc thử `id = "test-<uuid>"`, tiêu đề “🧪 Nhắc thử”, `due_at = now + 2 phút` với một mốc `0` (đúng giờ); cron gửi như bình thường rồi xóa việc `test-*` sau khi gửi. Không tạo gì trong Dexie.
- Worker ghi `last_send_at`, `last_send_ok`, `last_send_error`, `last_cron_at` vào bảng `settings`.
- **Cron `* * * * *`:** chọn `alerts` có `status = pending AND notify_at <= now`, nối với `reminders` chưa xong và chưa xóa; gửi Zalo; xử lý kết quả theo mục 7.8. Mốc đã quá 24h → `skipped` để không xả tin cũ. Hoàn thành/xóa việc → các mốc còn `pending` không được gửi.
- **Nội dung tin** (dòng đầu theo mốc): `⏰ Còn 1 giờ: {title}` / `⏰ Còn 30 phút: {title}` / `🔔 Đến giờ: {title}`; dòng 2 `🕒 {HH:mm dd/MM}`; dòng 3 `{🔴 Q1 Làm ngay | 🔵 Q2 Lên lịch | 🟠 Q3 Ủy quyền | ⚪ Q4 Để sau}`.

### 7.8 Độ tin cậy — bảo đảm bot kết nối được và chạy tự động

Căn cứ tài liệu chính thức https://bot.zaloplatforms.com/docs (đã đọc 29/11/2026): mọi API là `POST https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>`, phản hồi `{ok, result | description, error_code}`; `sendMessage` tính vào **hạn mức tin hằng tháng** của bot.

- **Chạy tự động không cần app mở:** Cloudflare Cron Trigger gọi Worker mỗi phút; mỗi lần chạy ghi `last_cron_at`. Không phụ thuộc điện thoại.
- **Phân loại lỗi `sendMessage` (theo bảng mã lỗi Zalo):**
  - Tạm thời — lỗi mạng/timeout, `403` (lỗi hệ thống Zalo), `503` (bảo trì), HTTP 5xx → giữ `pending`, thử lại ở các phút sau (tối đa trong cửa sổ 24h), lưu `attempts` + lỗi cuối.
  - Vĩnh viễn — `401` (token sai/hết hạn), `410` (chat_id sai), `422` (bot không được gửi tới chat_id), `423` (nội dung bị chặn), `400` → đánh dấu `failed` kèm mã + mô tả, không thử lại vô hạn.
  - `429` (hết hạn mức tháng) → `failed`, trạng thái chuyển 🔴 “Hết hạn mức tin Zalo tháng này”.
- **Chống gửi trùng:** trước khi gọi Zalo, cập nhật nguyên tử `status = 'sending'` có điều kiện (`WHERE status = 'pending'`); chỉ lần chạy giành được dòng mới gửi. Dòng kẹt `sending` > 5 phút được trả về `pending`.
- **Tự phát hiện sự cố, hiện trong app (chỉ báo header + Cài đặt):** 🔴 khi `getMe` lỗi, webhook không trỏ đúng Worker, chưa liên kết, có mốc `failed` chưa xem, hoặc `last_cron_at` cũ hơn 5 phút.
- **Tin tóm tắt buổi sáng (bật mặc định, tắt được trong Cài đặt qua `PUT /api/settings {morningSummary: bool}`):** 07:00 giờ VN mỗi ngày (cron kiểm tra, ghi `last_summary_date` để chỉ gửi 1 lần/ngày) bot gửi “☀️ Hôm nay có N việc: …” gồm các việc có hạn hôm nay hoặc quá hạn chưa xong (chỉ những việc có ngày, vì server chỉ biết các việc này). Vừa hữu ích, vừa là **nhịp tim**: ngày nào không nhận được nghĩa là hệ thống có vấn đề.
- **Kiểm thử tự động (không cần token thật):** Worker có test chạy trong môi trường Workers giả lập (`@cloudflare/vitest-pool-workers` + D1 cục bộ) với Zalo API được giả lập: liên kết qua webhook (đúng/sai secret, chat lạ), gửi thành công, từng nhóm mã lỗi, gửi lại, không gửi trùng khi 2 cron chạy chồng, bỏ qua mốc quá 24h, hoàn thành/xóa hủy mốc.
- **Kiểm thử thật sau deploy (`npm run smoke` trong `worker/`):** script gọi Worker thật bằng `APP_SECRET`: `status` (getMe, webhook, liên kết) → `test` (tin thử tới Zalo) → `test-scheduled` rồi đợi tới khi cron gửi xong (≤ 3 phút) và báo ✅/❌ từng bước. Đây là bằng chứng cuối cùng hệ thống chạy; cần người dùng đã đăng nhập Cloudflare (`wrangler login`) và tự nhập token bằng `wrangler secret put`.
- **Giới hạn không kiểm soát được (ghi rõ trong README):** Zalo bảo trì/sự cố; hết hạn mức tin tháng của gói bot; cron Cloudflare có thể trễ vài chục giây.

### 7.5 Đồng bộ phía app

- Chỉ đẩy reminders (không đẩy lists, notes). Đẩy cả việc không có ngày? Không — chỉ việc có `dueDate`, hoặc việc từng có ngày nay bị xóa ngày/xóa/hoàn thành (để server hủy).
- Kích hoạt: sau mỗi lần ghi, khi sự kiện `online`, khi app mở/hiện lại (`visibilitychange`). Thành công → set `syncedAt`.
- Chưa cấu hình Worker/secret → app vẫn chạy bình thường, hiện banner nhắc vào Cài đặt.

### 7.6 Giao diện (mobile-first, vùng ngón cái)

- Khung chính `h-[100dvh]`, safe-area insets; dark mode `prefers-color-scheme`.
- Bottom nav cố định: **Hôm nay | Ma trận | Danh sách**, nút nổi **`+`** mở Quick Add. Biểu tượng bánh răng ở header mở **Cài đặt**.
- **Chỉ báo kết nối Zalo luôn hiển thị** ở header mọi màn: chấm màu + nhãn ngắn — 🟢 “Zalo” (đã liên kết, lần gửi gần nhất OK), 🟡 “Chưa liên kết” / “Đang chờ đồng bộ”, 🔴 “Lỗi Zalo” (bot không hợp lệ, gửi lỗi, hoặc không gọi được Worker), ⚪ “Offline”. Chạm vào → mở thẳng phần Kết nối Zalo trong Cài đặt. Trạng thái lấy từ `GET /api/status` khi app mở, khi hiện lại, khi online và mỗi 60 giây lúc app đang mở; lưu bản gần nhất vào `settings` cục bộ để hiển thị khi offline.
- **Cài đặt › Kết nối Zalo** (thẻ riêng ở đầu trang):
  - Ô nhập URL Worker + APP_SECRET (ẩn/hiện), nút “Lưu & kiểm tra”.
  - Danh sách kiểm tra từng bước, mỗi dòng có ✅/❌ và mô tả lỗi: (1) Gọi được Worker, (2) Mật khẩu APP_SECRET đúng, (3) Token bot hợp lệ — hiện tên bot, (4) Webhook trỏ đúng Worker — nếu sai có nút **Cài lại webhook** (hiện `outcome`/`hint` của Zalo), (5) Đã liên kết tài khoản Zalo — hiện tên hiển thị + ngày liên kết, (6) Cron chạy gần nhất (cảnh báo nếu > 5 phút), lần gửi gần nhất, số mốc đang chờ, số mốc lỗi (chạm để xem chi tiết lỗi).
  - Hướng dẫn liên kết ngay trên thẻ: “Mở Zalo, nhắn tin bất kỳ cho bot” — app tự làm mới trạng thái mỗi 3 giây trong lúc chờ và báo khi đã liên kết. Đã liên kết thì có nút **Hủy liên kết**.
  - Công tắc **Tóm tắt buổi sáng 07:00**.
  - **Gửi tin thử:** ô nhập nội dung (tùy chọn, mặc định tin thử có giờ) + nút **Gửi thử**; kết quả hiện ngay bên dưới (thành công kèm giờ gửi, hoặc lỗi nguyên văn từ Zalo/Worker). Nút **Thử nhắc hẹn giờ**: tạo lịch nhắc thử sau 2 phút để kiểm tra cron thật sự gửi (việc thử tự xóa sau khi gửi).
- Màn Ma trận: nửa trên lưới 2×2 thẻ màu kèm số việc chưa xong; chạm thẻ → danh sách bên dưới trượt (CSS transform) sang việc của ô đó; mỗi việc có nút đổi ô nhanh (4 chấm màu).
- Danh sách: các List + smart list Lịch trình, Tất cả; tạo/sửa/xóa List.
- Chi tiết/sửa việc: bottom sheet (tiêu đề, ghi chú, ngày, giờ, lặp, ô, List, **Nhắc qua Zalo**).
- **Nhắc qua Zalo** (hiện khi việc có ngày): 3 nút bật/tắt chọn nhiều — `[Trước 1 giờ] [Trước 30 phút] [Đúng giờ]`, mặc định chỉ “Đúng giờ”. Cũng có trong Quick Add (hàng nút nhanh, biểu tượng chuông). Việc cả ngày: các mốc tính theo 08:00 (ghi chú nhỏ dưới nút). Danh sách việc hiển thị biểu tượng chuông kèm số mốc.

### 7.7 Quyết định bổ sung (quyết định của builder, sau vòng review)

- **Lặp khi hoàn thành trễ:** ngày kế tiếp tính từ `dueDate` cũ, cộng dồn từng chu kỳ cho tới khi **lớn hơn thời điểm hiện tại** (không tạo bản ghi ở quá khứ → không gửi bù, không bị bỏ qua). Bỏ đánh dấu hoàn thành một việc lặp → xóa (soft delete) bản kế tiếp do nó sinh ra nếu bản đó chưa bị sửa. Liên kết qua trường phụ `spawnedFromId?` trên reminders.
- **Tháng thiếu ngày:** kẹp về ngày cuối tháng; các lần sau tính từ ngày đã kẹp (31/1 → 28/2 → 28/3). Không lưu thêm “ngày gốc”.
- **Bộ tách từ an toàn:** chỉ khớp theo nguyên từ. Các từ ngắn dễ nhầm (`nay`, `mai`, `mốt`, `cn`) chỉ được nhận khi đứng **cuối câu** hoặc **ngay sau** `lúc`/`vào`/`ngày`/một mốc giờ (ví dụ “Họp 15h mai”). Các cụm rõ nghĩa (`hôm nay`, `ngày mai`, `thứ 6`, `15h`, `!q1`) khớp ở bất kỳ đâu. Mỗi chip xem trước **chạm để hủy** → từ đó được giữ lại trong tiêu đề.
- **Thứ trong tuần:** nếu hôm nay đúng thứ đó → hôm nay (trừ khi có giờ đã qua → tuần sau). `dd/mm` đã qua trong năm nay → năm sau.
- **Xóa List:** hỏi xác nhận kèm số việc; xóa mềm List và toàn bộ việc trong đó (đồng bộ xóa lên Worker để hủy nhắc). List "Cá nhân" mặc định không xóa được.

## 8. Kiểm thử

- Vitest unit test: bộ tách từ tiếng Việt, tính `dueDate` lặp kế tiếp, suy ra ô/tự động khẩn cấp, smart-list filter, logic chọn bản ghi cần gửi + upsert của Worker.
- `npm run build` (PWA) và `wrangler deploy --dry-run` (Worker) phải thành công.

## 9. Để lại cho builder

Cấu trúc component, tên file, thư viện phụ nhỏ (ví dụ `date-fns`), icon/màu List mặc định, hiệu ứng chuyển động, icon PWA (tạo SVG/PNG đơn giản), README hướng dẫn deploy từng bước (Pages, D1, Worker, secret, liên kết Zalo).
