# Yêu cầu triển khai: Đồng bộ & Cập nhật FCM Token sau đăng nhập

## 1. Mục đích & Vấn đề hiện tại

Hiện tại backend đã hỗ trợ lưu `user_sessions.fcm_token` và gửi thông báo đẩy qua `FcmPushSender`, tuy nhiên client mới chỉ truyền được `fcmToken` tại các endpoint:
- `POST /api/v1/auth/login` (`credentials.fcmToken`)
- `POST /api/v1/auth/register` (`registration.fcmToken`)
- `POST /api/v1/auth/change-password` (`password.fcmToken`)

Trong thực tế trên mobile (iOS & Android), phát sinh các tình huống khiến `user_sessions.fcm_token` bị `null` hoặc giữ token cũ:
1. **Auto-login khi mở lại app**: Người dùng đã đăng nhập sẵn từ phiên trước nên đi thẳng vào app bằng access token / refresh token đã lưu, không gọi lại `login()`.
2. **Cấp quyền thông báo trễ hoặc timeout lúc khởi động**: Lần đầu mở app, nếu người dùng bấm "Cho phép thông báo" muộn hơn lúc gọi `login()` hoặc mạng chậm khi lấy APNs/FCM token, `login()` gửi lên `fcmToken: null` và không có API nào để gửi bổ sung sau đó.
3. **Firebase tự làm mới (rotate) token**: Khi `FirebaseMessaging.instance.onRegistered` phát ra token mới sau khi app đã đăng nhập, mobile chỉ lưu được trong bộ nhớ cục bộ vì chưa có API đẩy lên server.
4. **Làm mới phiên (`POST /api/v1/auth/refresh`)**: `RefreshSessionUseCase` hiện giữ nguyên `session.fcmToken` cũ, chưa cho phép client gửi kèm `fcmToken` mới khi refresh.
5. **Bật/tắt thông báo đẩy trong Cài đặt chung**: Mobile cần đồng bộ trạng thái tắt thông báo (`fcmToken = null`) cho phiên hiện tại mà không phải ép người dùng đăng xuất.

---

## 2. Yêu cầu triển khai phía Backend

### 2.1. Bổ sung endpoint cập nhật FCM Token cho phiên hiện tại (Bắt buộc)

- **Endpoint**: `PATCH /api/v1/auth/fcm-token` (hoặc `PUT /api/v1/auth/session/fcm-token`)
- **Xác thực**: `@ApiBearerAuth()` (chỉ dùng cho phiên đã đăng nhập, lấy `userId` / `sessionId` từ JWT principal).
- **Request Body**:
  ```json
  {
    "fcmToken": "string | null",
    "deviceId": "string (optional)"
  }
  ```
- **Quy tắc xử lý**:
  - Cập nhật cột `fcm_token` cho phiên active (`revoked_at IS NULL`) hiện tại của user (ưu tiên xác định theo `sessionId` trong JWT nếu có, fallback theo `(userId, deviceId)` mới nhất).
  - Nếu `fcmToken` là `null` hoặc chuỗi rỗng `""`: cập nhật `fcm_token = NULL` để ngừng gửi push tới thiết bị/phiên này (phục vụ nút tắt Push Notification trong Cài đặt).
  - Nếu `fcmToken` hợp lệ: lưu giá trị mới; đảm bảo độ dài cột `user_sessions.fcm_token` đủ chứa FCM token thực tế (hiện tại là `varchar(255)`, khuyến nghị kiểm tra/nâng lên `varchar(512)` hoặc `text` nếu cần).
- **Response**: Chuẩn `ResponseDto` của `AuthController` (trả `200 OK` kèm trạng thái cập nhật thành công).

### 2.2. Cho phép gửi kèm `fcmToken` khi làm mới phiên (Khuyến nghị)

- **Endpoint**: `POST /api/v1/auth/refresh` (`RefreshSessionBodyDto`)
- **Thay đổi**:
  - Thêm trường tùy chọn `session.fcmToken?: string` vào `RefreshSessionBodyDto` và `IRefreshSessionCommand`.
  - Trong `RefreshSessionUseCase`, khi gọi `this.sessionIssuer.issue(...)`, nếu client có truyền `fcmToken` mới thì ưu tiên dùng token mới; nếu không truyền thì giữ nguyên `session.fcmToken ?? undefined` như hiện tại.

### 2.3. Tài liệu & Hợp đồng API

- Cập nhật DTO trong `@chantam.vn/chantam.core-lib`.
- Cập nhật Swagger / OpenAPI và các file tài liệu (`docs/API.md`, `docs/API-ROUTES.md`, `docs/API-ERRORS.md`) để phía mobile tích hợp đồng bộ.

---

## 3. Tiêu chí nghiệm thu (Acceptance Criteria)

- [ ] User đã đăng nhập (auto-login) gọi `PATCH /api/v1/auth/fcm-token` với token hợp lệ thì `user_sessions.fcm_token` được cập nhật trong DB và `FcmPushSender` gửi được thông báo tới thiết bị đó.
- [ ] Gọi endpoint với `fcmToken: null` thì `user_sessions.fcm_token` chuyển về `NULL` và không nhận push nữa.
- [ ] Gọi `POST /api/v1/auth/refresh` có kèm `session.fcmToken` mới thì session mới tạo lưu đúng token mới; không kèm thì giữ hành vi cũ.
- [ ] Có unit/integration test cho cả cập nhật token, xoá token (`null`), và refresh kèm token mới.
