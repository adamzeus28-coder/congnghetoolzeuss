# ZEUSS SHOP — Gói Source Code Giáng Sinh (Mã hóa toàn bộ dữ liệu API & thông tin nhạy cảm)

Gói này gồm đầy đủ file để deploy lên Cloudflare Workers:
- `wrangler.toml`: Cấu hình Worker tên `congnghetoolzeuss`, trỏ tới `worker_4.js`, thư mục static assets `.` và binding `ZEUSS_KV`.
- `index.html`: Giao diện trang chủ Giáng sinh, đã ẩn thông tin tài khoản/liên hệ tĩnh khỏi HTML.
- `worker_4.js`: Xác thực phiên & trạng thái VIP ở server, trả dữ liệu API dự đoán, trạng thái tài khoản, cấu hình, thông tin thanh toán/hỗ trợ và thao tác Admin dưới dạng mã hóa **AES-GCM 256-bit** (PBKDF2-SHA256 + IV ngẫu nhiên + salt theo từng phiên/endpoint).
- `app.js`: Tự động giải mã payload AES-GCM trong bộ nhớ trình duyệt, lưu phiên qua khóa ẩn thay vì tên khóa dễ nhận diện và gắn thông tin thanh toán/hỗ trợ động.

## Lưu ý bảo mật quan trọng:
1. Nên cấu hình `MASTER_ENC_KEY`, `BANK_ACCOUNT`, `BANK_OWNER` và các `*_URL` dưới dạng **Secret / Variable** trên Cloudflare Dashboard thay vì ghi trực tiếp vào file đẩy lên GitHub công khai.
2. Khi đổi `MASTER_ENC_KEY` ở Worker, nhớ đồng bộ `CLIENT_SHIELD_KEY` ở `app.js` (hoặc dùng cơ chế đồng bộ khóa của bạn).
3. Lưu ý rằng mã JavaScript chạy ở trình duyệt luôn có thể bị người dùng am hiểu đọc nếu soi kỹ DevTools — vì vậy mọi kiểm tra quyền VIP, số dư, key, giftcode và gọi API nguồn đều được giữ chặt ở `worker_4.js`.

## Cập nhật đồng bộ toàn máy chủ & Thông báo
- Mọi thay đổi trong Admin Panel (Thông báo `notice`, Bảo trì BET VIP / LC79, Bảng Top Nạp, Key VIP, Số dư, Khóa/Mở tài khoản, Giftcode) đều ghi trực tiếp vào Cloudflare KV (`ZEUSS_KV`) qua `worker_4.js`.
- Khi Admin đăng hoặc cập nhật thông báo (`notice`), nội dung được lưu trên server và tự động hiển thị cho toàn bộ người dùng (cả khách chưa đăng nhập và thành viên đã đăng nhập). Khi người dùng bấm `OK, ĐÃ HIỂU`, thông báo hiện tại sẽ được ghi nhận; nếu Admin đăng nội dung thông báo mới, modal sẽ tự bật lại cho tất cả mọi người.

- Đã cấu hình `[assets] directory = "./public"` và đặt bản sao `index.html`, `app.js` trong `./public` (cũng như ở thư mục gốc) để tránh lỗi thiếu thư mục `public` khi chạy `npx wrangler deploy`.
