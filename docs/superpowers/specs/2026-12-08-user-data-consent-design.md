# Đồng ý điều khoản sử dụng dữ liệu khi đăng ký — Thiết kế

Ngày: 08/12/2026 · Phạm vi: backend Chân Tâm (core + core-lib). Admin UI là đợt sau.

## 1. Mục đích và lý do

Khi đăng ký tài khoản, người dùng phải xác nhận đồng ý điều khoản sử dụng dữ liệu. Backend
phải **chứng minh được** sự đồng ý đó: người dùng đồng ý **văn bản nào** (đúng nội dung),
**lúc nào**, **từ đâu**, và đồng ý **theo từng mục đích**; mục đích tuỳ chọn thì rút lại được.

Lý do: Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025 — sự đồng ý phải rõ ràng,
theo từng mục đích, im lặng không phải là đồng ý, bên xử lý phải chứng minh được (xem bản rà soát
`ChanTam_RaSoat_BaoVeDuLieuCaNhan_2026-12-07.docx`). Hiện hệ thống không lưu bất kỳ sự đồng ý nào.

## 2. Mục tiêu / Không làm / Chống mục tiêu

**Mục tiêu**
- Đăng ký bắt buộc gửi danh sách đồng ý; thiếu mục đích bắt buộc → 400, không tạo tài khoản.
- Lưu lịch sử đồng ý/rút lại bất biến, trỏ khoá ngoại tới đúng phiên bản văn bản.
- Văn bản điều khoản có phiên bản, đã công bố thì không sửa; đổi nội dung = phiên bản mới.
- Người dùng xem trạng thái, đồng ý, rút lại; biết mục đích bắt buộc nào đang chờ mình đồng ý.
- Hai mục đích tuỳ chọn **được hệ thống tuân theo thật** (broadcast, lưu vị trí).
- Admin API tạo nháp, công bố phiên bản, tra lịch sử đồng ý của một người.

**Không làm (đợt này)**
- Màn Admin (đợt sau, repo `thientam_admin`).
- Chặn API khi người dùng còn nợ đồng ý bắt buộc (sẽ làm hỏng các bản app cũ).
- Nội dung pháp lý chính thức — seed bản v1 nội dung tạm, chủ dự án/luật sư thay.
- Đa ngôn ngữ văn bản.

**Chống mục tiêu (làm vậy là hỏng dù chạy được)**
- Ô tuỳ chọn hiển thị nhưng hệ thống vẫn làm như đã đồng ý.
- Sửa nội dung một phiên bản đã có người đồng ý (mất bằng chứng).
- Xoá/ghi đè bản ghi đồng ý cũ khi rút lại.
- Mặc định coi là đồng ý khi client không gửi gì.
- Lưu IP/thiết bị dạng thô.

## 3. Ràng buộc

- NestJS 11 + Fastify, TypeORM + raw SQL, PostgreSQL; bọc body `{ registration: ... }` như hiện tại.
- Branch: làm trên `feat/user-data-consent` từ `develop`, PR vào `develop`.
- Thay đổi tương thích ngược ở phía đọc; phía đăng ký **cố ý phá vỡ** cho app cũ (xem §6.3).
- Băm IP/thiết bị bằng `hashSignupFingerprint` có sẵn (`core/src/infrastructure/security/signup-fingerprint.ts`).
- Kiểm tra bằng DB thật (`test/*.check.ts`) cho SQL mới; bảng mới phải vào seed full và
  `test:seed-full`; chạy đủ `test:*` liên quan trước PR.

## 4. Các cách đã cân nhắc

| Cách | Mô tả | Đánh đổi |
|---|---|---|
| 1. Sổ ghi đồng ý + phiên bản trong `system_configs` | Bảng `user_consents` append-only; số phiên bản và link văn bản là JSON trong `system_configs` | Rẻ; nhưng chỉ chứng minh được số phiên bản, không chứng minh được nội dung |
| 2. Cột trên `users` | `terms_version`, `marketing_opt_in`… | Rút lại = ghi đè, mất lịch sử. **Loại** |
| **3. Sổ ghi + bảng `consent_documents`** (đã chọn) | Như 1 nhưng văn bản là bảng riêng có nội dung + hash, bất biến sau công bố; bản ghi đồng ý trỏ khoá ngoại tới phiên bản | Chứng minh chặt nhất; thêm một bảng và API admin. Màn Admin để đợt sau |

Chủ dự án chọn **cách 3**, chia hai đợt: backend trước, Admin UI sau.

## 5. Mô hình dữ liệu

### 5.1 Mục đích (`ConsentPurpose`, khai trong core-lib)

| Mã | Bắt buộc | Nội dung |
|---|---|---|
| `TERMS_AND_PRIVACY` | có | Điều khoản sử dụng + xử lý dữ liệu cốt lõi: tài khoản, đăng bài, chat, trao tặng |
| `LOCATION` | không | Lưu vị trí mặc định (`users.default_location`); gợi ý đồ quanh đây; nhận thông báo theo vùng |
| `PROMOTIONAL_NOTIFICATIONS` | không | Nhận thông báo broadcast từ Admin |

"Bắt buộc" là thuộc tính của **mục đích** (hằng số trong code), không phải cột cấu hình — đổi
mục đích bắt buộc là đổi hành vi hệ thống, phải qua code review.

### 5.2 Bảng `consent_documents`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `global_id` | uuid PK | |
| `purpose` | text, CHECK ∈ 3 mã | |
| `version` | integer > 0 | tăng dần trong mỗi `purpose`; UNIQUE(`purpose`,`version`) |
| `title` | text not null | |
| `summary` | text not null | đoạn ngắn hiện cạnh checkbox |
| `content` | text not null | toàn văn (Markdown) |
| `content_hash` | text not null | sha256 hex của `title + "\n" + summary + "\n" + content`, tính ở backend |
| `status` | text CHECK ∈ `DRAFT`,`PUBLISHED`,`RETIRED` | |
| `published_at` | timestamptz null | CHECK: `status='DRAFT'` ⇔ `published_at IS NULL` |
| `created_by`, `published_by` | uuid → users, ON DELETE SET NULL | |
| `created_at`, `updated_at` | timestamptz | |

- Mỗi `purpose` có **tối đa một** bản `PUBLISHED`: partial unique index `WHERE status='PUBLISHED'`.
- Công bố bản mới (trong một transaction): bản `PUBLISHED` cũ → `RETIRED`, bản nháp → `PUBLISHED`.
- Trigger chặn `UPDATE` các cột `title/summary/content/content_hash/purpose/version` khi bản ghi
  không còn `DRAFT`, và chặn `DELETE` bản không phải `DRAFT`. Chỉ cho đổi `status`
  `PUBLISHED→RETIRED`.

### 5.3 Bảng `user_consents` (append-only)

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | bigserial PK | |
| `user_id` | uuid → users(global_id) ON DELETE RESTRICT | user xoá mềm nên không vướng |
| `document_id` | uuid → consent_documents(global_id) ON DELETE RESTRICT | |
| `purpose` | text | chép từ document để truy vấn nhanh; trigger kiểm khớp |
| `decision` | text CHECK ∈ `GRANTED`,`WITHDRAWN` | |
| `source` | text CHECK ∈ `REGISTRATION`,`IN_APP`,`ADMIN_MIGRATION` | |
| `ip_hash`, `device_hash` | text null | `hashSignupFingerprint('IP'|'DEVICE', …)` |
| `created_at` | timestamptz default now() | |

- Trigger chặn mọi `UPDATE`/`DELETE`.
- Index `(user_id, purpose, id DESC)` để lấy trạng thái hiện tại.
- **Trạng thái hiện tại** của (user, purpose) = dòng có `id` lớn nhất. Đồng ý **hiệu lực** khi dòng
  đó là `GRANTED`. Với mục đích bắt buộc, còn phải trỏ tới bản đang `PUBLISHED` — nếu không thì
  mục đích đó nằm trong `pending`.
- Với mục đích tuỳ chọn, `GRANTED` một bản đã `RETIRED` **vẫn hiệu lực** (đổi văn bản tuỳ chọn
  không tự tắt quyền của người dùng), nhưng vẫn báo `hasNewerVersion: true` để app có thể hỏi lại.

## 6. API

### 6.1 Công khai

`GET /consent-documents/current` (không cần đăng nhập): trả bản `PUBLISHED` của từng mục đích —
`{ documentId, purpose, required, version, title, summary, content, contentHash, publishedAt }`.
App gọi trước khi hiện form đăng ký.

### 6.2 Đăng ký

`IRegisterDto` thêm trường bắt buộc:

```ts
consents: Array<{ documentId: string; granted: boolean }>;
```

- Mỗi `documentId` phải là bản `PUBLISHED` hiện tại; trùng mục đích → 400.
- Phải có `TERMS_AND_PRIVACY` với `granted: true`, nếu không → 400 `CONSENT_REQUIRED`.
- Mục đích tuỳ chọn không gửi = **không đồng ý** (không ghi dòng nào). Gửi `granted: false`
  cũng không ghi dòng (chưa từng đồng ý thì không có gì để rút).
- Gửi bản đã `RETIRED` (app mở form trước lúc công bố bản mới) → 409 `CONSENT_DOCUMENT_OUTDATED`
  để app tải lại điều khoản.
- Kiểm tra **trước** khi tạo user; ghi `user_consents` trong **cùng transaction** với tạo user
  (`createWithReferral`), `source = REGISTRATION`, kèm `ip_hash`, `device_hash`.

### 6.3 App cũ không gửi `consents`

Đăng ký bị 400. Đây là chủ ý: không có cách hợp pháp nào để tạo tài khoản mà không có đồng ý.
App phải phát hành bản mới **trước** khi backend lên production (thứ tự deploy ghi trong PR).

### 6.4 Người dùng

- `GET /me/consents` → `{ items: [{ purpose, required, granted, documentId, version, decidedAt,
  hasNewerVersion }], pending: [purpose…] }`. `pending` = mục đích bắt buộc chưa đồng ý bản hiện hành.
  App gọi sau khi đăng nhập; `pending` không rỗng → hiện popup chặn trong app.
  (Không gắn vào `GET /auth/me` vì route đó cố ý chỉ đọc token, không chạm DB.)
- `POST /me/consents` body `{ consent: { documentId, granted } }`:
  - `granted: true` → ghi `GRANTED`, `source = IN_APP`. Bản phải đang `PUBLISHED`.
  - `granted: false` → chỉ cho mục đích tuỳ chọn và đang hiệu lực; ghi `WITHDRAWN` trỏ tới
    document của lần `GRANTED` gần nhất. Rút mục đích bắt buộc → 400 kèm hướng dẫn dùng xoá tài khoản.
  - Gửi lại đúng trạng thái hiện có **trên cùng document** → 200, không ghi dòng mới (idempotent).
    Đồng ý lại trên phiên bản mới hơn là thay đổi → ghi dòng mới.

### 6.5 Admin (quyền mới `consent.manage`; xem lịch sử dùng `consent.read`)

Migration cấp `consent.manage` cho `SUPER_ADMIN`, `POLICY_ADMIN`; `consent.read` cho hai vai đó và
`AUDITOR` *(quyết định của người viết; cập nhật `permission-inventory`/`admin-rbac` cho khớp)*.

- `GET /admin/consent-documents?purpose=&status=` — danh sách.
- `POST /admin/consent-documents` — tạo nháp `{ purpose, title, summary, content }`; version = max+1.
- `PATCH /admin/consent-documents/:id` — sửa nháp; không phải `DRAFT` → 409.
- `POST /admin/consent-documents/:id/publish` — công bố; ghi `admin_audit_logs`.
- `GET /admin/users/:userId/consents` — toàn bộ lịch sử đồng ý của một người (kèm version, hash).

## 7. Tuân theo mục đích tuỳ chọn

**`PROMOTIONAL_NOTIFICATIONS`** — mọi broadcast Admin (`ALL`, `GROUP`, `AREA`) chỉ gửi tới người
có đồng ý hiệu lực. Hai chỗ phải cùng điều kiện `EXISTS`:
- đếm: `countAudience` trong `core/src/infrastructure/repository/notification-broadcast.repository.ts`;
- chọn người nhận: `BulkNotifyAudienceRepository.findActiveUserIdsAfter` trong
  `core/src/infrastructure/repository/lunar-holiday.repository.ts`. Hàm này còn được
  `notify-lunar-observance.use-case.ts` gọi (thông báo ngày rằm/lễ cho mọi người). **Q2: thông báo
  ngày rằm/lễ KHÔNG cần đồng ý** (nhắc lịch thuộc dịch vụ) — nên hàm nhận thêm tham số bắt buộc
  `requirePromotionalConsent: boolean`; broadcast truyền `true`, lunar truyền `false`. Bắt buộc
  (không mặc định) để người gọi mới phải tự quyết. `test:lunar` phải chứng minh lunar vẫn tới
  người chưa đồng ý; `test:broadcast` chứng minh broadcast thì không.
Đưa điều kiện vào một fragment dùng chung; đồng thời gom luôn bộ lọc GROUP/AREA đang chép ở hai chỗ.
Thông báo nghiệp vụ (chat, trao tặng, chiến dịch mình tham gia…) không bị ảnh hưởng.

**`LOCATION`**
- `update-own-profile.use-case.ts`: đặt `defaultLocation` khác null khi chưa có đồng ý hiệu lực →
  403 `CONSENT_REQUIRED` (purpose `LOCATION`). Đặt null luôn được.
- Rút `LOCATION` → trong cùng transaction đặt `users.default_location = NULL`.
- Hệ quả tự nhiên (không sửa thêm): `nearby` với `useDefaultLocation` báo
  `DiscoveryOriginUnavailable`; broadcast `AREA` không tới; điều kiện tạo nhóm cần vị trí sẽ không
  đạt; **không được tính vào thành viên hoạt động của nhóm và không nhận affiliate** (chia thưởng ở
  `affiliate.repository.ts` và đếm ở `group.repository.ts` chỉ lấy người có `default_location` trong
  bán kính nhóm). **Q3: chủ dự án chấp nhận hệ quả này.** `summary` của bản v1 `LOCATION` phải nói rõ:
  không chia sẻ vị trí thì không được tính vào thành viên hoạt động của nhóm và không nhận thưởng nhóm. Toạ độ gửi theo từng request (`lat/lng`) không lưu nên không cần đồng ý này.

## 8. Tài khoản đã tồn tại

- Không có dòng `user_consents` nào → `pending` chứa `TERMS_AND_PRIVACY` → app hỏi khi mở.
- Hai mục đích tuỳ chọn mặc định **không đồng ý** ⇒ người cũ **ngừng nhận broadcast** cho tới khi
  bật lại (chủ dự án đã được báo hệ quả này).
- **Vị trí mặc định đã lưu của người cũ (Q1 = a):** migration ghi một dòng `LOCATION` `GRANTED`,
  `source = ADMIN_MIGRATION`, trỏ tới bản v1 `LOCATION`, cho mọi user có `default_location IS NOT NULL`
  (không có `ip_hash`/`device_hash`). Lý do: chính người dùng đã tự nhập vị trí cho đúng mục đích này.
  Nhờ vậy nhóm, affiliate, nearby, broadcast theo vùng không gãy. Điểm yếu pháp lý đã được chủ dự án
  chấp nhận: đây không phải một lần bấm đồng ý thật. Để bù, `GET /me/consents` trả thêm
  `notices: ['LOCATION_ASSUMED']` khi trạng thái `LOCATION` hiện tại đến từ `ADMIN_MIGRATION`
  — app báo cho người dùng và cho tắt; notice tự hết khi người dùng tự quyết (`IN_APP`).
- Không back-fill gì cho `TERMS_AND_PRIVACY` và `PROMOTIONAL_NOTIFICATIONS`.

## 9. Seed và kiểm thử

- Migration seed bản v1 `PUBLISHED` cho cả ba mục đích (nội dung tạm, ghi rõ "bản nháp pháp lý").
  Không có bản `PUBLISHED` nào thì đăng ký không thể chạy — migration đảm bảo luôn có.
- Seed full: mỗi người dùng mẫu có `TERMS_AND_PRIVACY`; một phần có `LOCATION` /
  `PROMOTIONAL_NOTIFICATIONS`; một người đã rút `LOCATION`.
- Unit: register (thiếu/sai/retired/trùng), consent use cases (đồng ý, rút, idempotent, rút bắt buộc).
- DB thật (`test/consent.check.ts`, `test:consent`): trigger bất biến, partial unique PUBLISHED,
  công bố đổi trạng thái nguyên tử, trạng thái hiện tại lấy đúng dòng mới nhất, broadcast đếm và
  chọn người nhận bỏ người chưa đồng ý, rút LOCATION xoá `default_location`.
- Cập nhật `docs/API.md`, Swagger, `config-inventory`/`admin-rbac` nếu quyền mới cần khai.

## 10. Phần để người làm quyết

- Tên file/module, cách chia use case, tên exception (theo mẫu hiện có).
- Truy vấn trạng thái hiện tại (`DISTINCT ON` hay `LATERAL`), miễn có index §5.3.
- Định dạng lỗi theo `ValidationFailedException`/exception domain có sẵn.

## 11. Quyết định đã chốt (08/12/2026)

- Q1 vị trí người cũ → **(a)** coi là đã đồng ý qua `ADMIN_MIGRATION`, có notice để người dùng tắt.
- Q2 thông báo ngày rằm/lễ → **không** cần `PROMOTIONAL_NOTIFICATIONS`.
- Q3 không đồng ý `LOCATION` thì mất tính thành viên hoạt động + affiliate → **chấp nhận**.
- Quyết định của người viết: quyền admin như §6.5; đồng ý lại trên phiên bản mới ghi dòng mới.
- Không còn câu hỏi mở.
