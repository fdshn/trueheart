# Đồng ý điều khoản sử dụng dữ liệu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đăng ký bắt buộc đồng ý điều khoản theo phiên bản; lưu sổ đồng ý bất biến theo từng mục đích; người dùng xem/đồng ý/rút; Admin quản lý văn bản; broadcast và vị trí mặc định tuân theo đồng ý.

**Architecture:** Hai bảng mới `consent_documents` (văn bản có phiên bản, bất biến sau công bố) và `user_consents` (append-only, FK tới phiên bản). Quy tắc thuần (trạng thái hiện tại, pending, notice) ở core-lib; SQL ở `ConsentRepository`; điều kiện "đồng ý hiệu lực" cho truy vấn hàng loạt là một fragment SQL dùng chung.

**Tech Stack:** NestJS 11 + Fastify, TypeORM raw SQL, PostgreSQL/PostGIS, class-validator, Jest, check DB thật bằng ts-node.

**Spec:** `docs/superpowers/specs/2026-12-08-user-data-consent-design.md`

Đường dẫn dưới đây tương đối với `suites/chantam.vn/chantam/` trừ khi bắt đầu bằng `docs/` hay `scripts/` (gốc repo).

## Global Constraints

- Nhánh `feat/user-data-consent` (từ `origin/develop`, `--no-track`); PR vào `develop`, push bằng `git push -u origin feat/user-data-consent`.
- Mục đích: `TERMS_AND_PRIVACY` (bắt buộc), `LOCATION`, `PROMOTIONAL_NOTIFICATIONS` (tuỳ chọn). Thứ tự cố định đó ở mọi danh sách trả ra.
- `content_hash` = sha256 hex của `title + "\n" + summary + "\n" + content` (UTF-8).
- `decision` ∈ `GRANTED`,`WITHDRAWN`; `source` ∈ `REGISTRATION`,`IN_APP`,`ADMIN_MIGRATION`; `status` ∈ `DRAFT`,`PUBLISHED`,`RETIRED`.
- IP/thiết bị chỉ lưu dạng `hashSignupFingerprint('IP'|'DEVICE', value, config.security.phoneHashPepper)`.
- Quyền: `consent.manage` → `SUPER_ADMIN`,`POLICY_ADMIN`; `consent.read` → `SUPER_ADMIN`,`POLICY_ADMIN`,`AUDITOR`.
- Mã lỗi khối mới `0x19_xx` (xem Task 1).
- core-lib phải build lại trước khi chạy test core: `npm run build --workspace=@chantam.vn/chantam.core-lib`.
- File viết bằng LF; không dùng `Path.write_text` trên Windows.
- Trước PR chạy đủ: `npm test --workspace=@chantam.vn/chantam.core`, `lint`, và các `test:` nêu ở Task 8.

## Review Focus

1. **Công bố bản mới đúng lúc người dùng đang đăng ký** — người dùng gửi `documentId` vừa thành `RETIRED`: phải 409 `CONSENT_DOCUMENT_OUTDATED`, không tạo tài khoản (kiểm lại trong transaction, không chỉ trước đó). Test ở Task 4 (check DB).
2. **Bấm "rút" hai lần cùng lúc** — không được ghi hai dòng `WITHDRAWN` liên tiếp: khoá dòng `users` (`FOR UPDATE`) trước khi đọc trạng thái. Test ở Task 3.
3. **Số người nhận broadcast Admin thấy ≠ số thật sự gửi** khi thêm điều kiện đồng ý: `countAudience` và `findActiveUserIdsAfter` phải dùng chung fragment. Test ở Task 6.
4. **Người cũ được ghi nhận LOCATION tự động** — notice `LOCATION_ASSUMED` phải biến mất ngay khi họ tự quyết (đồng ý lại hay rút). Test ở Task 1 (hàm thuần) và Task 3.
5. **Đặt vị trí = null khi chưa đồng ý** phải được phép (xoá dữ liệu không cần đồng ý); chỉ đặt khác null mới bị 403. Test ở Task 7.

---

### Task 1: core-lib — mô hình, DTO interface, mã lỗi

**Files:**
- Create: `core-lib/src/models/consent.ts`, `core-lib/src/models/consent.spec.ts`
- Create: `core-lib/src/dto/consent/consent.dto.ts`, `core-lib/src/dto/consent/index.ts`
- Modify: `core-lib/src/models/index.ts`, `core-lib/src/dto/index.ts`
- Modify: `core-lib/src/dto/auth/register.dto.ts` (thêm `consents`)
- Modify: `core-lib/src/consts/error-codes.ts`, `core-lib/src/consts/error-catalog.ts`, `core-lib/src/consts/error-catalog.spec.ts`

**Interfaces — Produces:**
```ts
export const ConsentPurposes = ['TERMS_AND_PRIVACY', 'LOCATION', 'PROMOTIONAL_NOTIFICATIONS'] as const;
export type ConsentPurpose = (typeof ConsentPurposes)[number];
export const RequiredConsentPurposes: readonly ConsentPurpose[] = ['TERMS_AND_PRIVACY'];
export const ConsentDecisions = ['GRANTED', 'WITHDRAWN'] as const;          // type ConsentDecision
export const ConsentSources = ['REGISTRATION', 'IN_APP', 'ADMIN_MIGRATION'] as const; // type ConsentSource
export const ConsentDocumentStatuses = ['DRAFT', 'PUBLISHED', 'RETIRED'] as const;   // type ConsentDocumentStatus
export const ConsentNotices = ['LOCATION_ASSUMED'] as const;                // type ConsentNotice
export function isConsentPurpose(value: unknown): value is ConsentPurpose;

/** Dòng mới nhất của một (user, purpose) — đầu vào cho summarize. */
export interface ILatestConsentDecision {
  purpose: ConsentPurpose; documentId: string; version: number;
  decision: ConsentDecision; source: ConsentSource; decidedAt: Date;
}
export interface ICurrentConsentDocumentRef { purpose: ConsentPurpose; documentId: string; version: number; }

export function summarizeConsents(
  current: readonly ICurrentConsentDocumentRef[],
  latest: readonly ILatestConsentDecision[],
): IMyConsentsDto;
```
`core-lib/src/dto/consent/consent.dto.ts`:
```ts
export interface IConsentDocumentDto { documentId; purpose; required: boolean; version; title; summary; content; contentHash; publishedAt: Date }
export interface IConsentChoiceDto { documentId: string; granted: boolean }
export interface IMyConsentItemDto { purpose; required; granted: boolean; documentId: string | null; version: number | null; decidedAt: Date | null; hasNewerVersion: boolean }
export interface IMyConsentsDto { items: IMyConsentItemDto[]; pending: ConsentPurpose[]; notices: ConsentNotice[] }
export interface IRecordConsentBodyDto { consent: IConsentChoiceDto }
export interface IAdminConsentDocumentDto extends Omit<IConsentDocumentDto,'publishedAt'> { status: ConsentDocumentStatus; publishedAt: Date | null; createdAt: Date; updatedAt: Date }
export interface IConsentDocumentDraftInput { purpose: ConsentPurpose; title: string; summary: string; content: string }
export interface ICreateConsentDocumentBodyDto { document: IConsentDocumentDraftInput }
export interface IUpdateConsentDocumentBodyDto { document: Partial<Omit<IConsentDocumentDraftInput,'purpose'>> }
export interface IUserConsentHistoryItemDto { id: string; purpose; documentId; version; contentHash; decision; source; hasIpHash: boolean; hasDeviceHash: boolean; createdAt: Date }
```
`IRegisterDto` thêm: `consents: IConsentChoiceDto[];` (JSDoc: lấy `documentId` từ `GET /consent-documents/current`; phải có `TERMS_AND_PRIVACY` `granted: true`).

Mã lỗi (thêm cuối enum, khối mới):

| Key | Code | HTTP | message |
|---|---|---|---|
| `CONSENT_REQUIRED` | `0x19_01` | 400 | `Phải đồng ý Điều khoản & Chính sách dữ liệu` |
| `CONSENT_DOCUMENT_OUTDATED` | `0x19_02` | 409 | `Điều khoản đã có phiên bản mới — tải lại và đồng ý bản mới` |
| `CONSENT_DOCUMENT_NOT_FOUND` | `0x19_03` | 404 | `Không tìm thấy văn bản điều khoản` |
| `CONSENT_NOT_WITHDRAWABLE` | `0x19_04` | 400 | `Không rút được đồng ý bắt buộc — muốn ngừng thì xoá tài khoản` |
| `CONSENT_DOCUMENT_NOT_DRAFT` | `0x19_05` | 409 | `Văn bản đã công bố không sửa được — tạo phiên bản mới` |
| `LOCATION_CONSENT_REQUIRED` | `0x19_06` | 403 | `Cần đồng ý chia sẻ vị trí trước khi lưu vị trí mặc định` |

- [ ] **Step 1: Viết test `consent.spec.ts`** với các ca của `summarizeConsents` (current = 3 bản v1, id `t1`,`l1`,`p1`):
  - `latest = []` → `pending = ['TERMS_AND_PRIVACY']`, mọi `granted=false`, `documentId=null`, `notices=[]`.
  - TERMS `GRANTED` trên `t1` → `pending=[]`, item TERMS `granted=true`, `hasNewerVersion=false`.
  - current TERMS là `t2` (v2), latest TERMS `GRANTED` trên `t1` v1 → `pending=['TERMS_AND_PRIVACY']`, item TERMS `granted=false`, `hasNewerVersion=true`.
  - current LOCATION `l2` v2, latest LOCATION `GRANTED` `l1` v1 → item `granted=true`, `hasNewerVersion=true` (tuỳ chọn không tự tắt).
  - LOCATION `GRANTED` source `ADMIN_MIGRATION` → `notices=['LOCATION_ASSUMED']`; source `IN_APP` → `notices=[]`; `WITHDRAWN` source `IN_APP` → `notices=[]`.
  - `items` luôn đúng thứ tự `ConsentPurposes`, `required` đúng.
  Thêm vào `error-catalog.spec.ts` một `describe` kiểm 6 key trên ra đúng mã `0x1901..0x1906` và HTTP `[400,409,404,400,409,403]`.
- [ ] **Step 2: Chạy** `npm test --workspace=@chantam.vn/chantam.core-lib -- consent error-catalog` — Expected: FAIL (module/key chưa có).
- [ ] **Step 3: Cài đặt** các file trên.
- [ ] **Step 4: Chạy lại** — Expected: PASS. Rồi `npm run build --workspace=@chantam.vn/chantam.core-lib` — Expected: exit 0.
- [ ] **Step 5: Commit** `feat(consent): mô hình đồng ý và mã lỗi ở core-lib`.

---

### Task 2: Migration — bảng, trigger, quyền, bản v1, back-fill LOCATION

**Files:**
- Create: `core/src/infrastructure/persistence/migrations/1804900000000-UserDataConsent.ts`
- Modify: `core/src/infrastructure/persistence/migrations/index.ts`
- Create: `core/test/consent.check.ts`; Modify: `core/package.json` (`"test:consent": "ts-node -r tsconfig-paths/register test/consent.check.ts"`)

**Interfaces — Produces:** bảng và cột đúng spec §5.2–5.3; tên ràng buộc:
`CHK_consent_documents_purpose`, `CHK_consent_documents_status`, `CHK_consent_documents_published_at`, `UQ_consent_documents_purpose_version`, `UQ_consent_documents_one_published` (partial, `WHERE status='PUBLISHED'`), `IDX_user_consents_latest (user_id, purpose, id DESC)`, trigger function `enforce_consent_document_immutability()` và `enforce_user_consent_append_only()`, trigger `enforce_user_consent_purpose_match` (BEFORE INSERT: `NEW.purpose` = purpose của document).

Nội dung `up` (thứ tự):
1. `CREATE TABLE consent_documents` (cột §5.2, `global_id uuid PK DEFAULT gen_random_uuid()`, `created_by/published_by uuid REFERENCES users(global_id) ON DELETE SET NULL`).
2. Trigger bất biến: `BEFORE UPDATE` — nếu `OLD.status <> 'DRAFT'` mà một trong `purpose, version, title, summary, content, content_hash` đổi → `RAISE EXCEPTION`; chuyển trạng thái chỉ cho `DRAFT→PUBLISHED`, `PUBLISHED→RETIRED`. `BEFORE DELETE` — `OLD.status <> 'DRAFT'` → `RAISE`.
3. `CREATE TABLE user_consents` (cột §5.3; FK `ON DELETE RESTRICT`; CHECK decision/source); trigger `BEFORE UPDATE OR DELETE` → `RAISE`; trigger khớp purpose.
4. Quyền `consent.manage`, `consent.read` + gán vai (mẫu `1800700000000-AddPointReadPermission.ts`).
5. Ba bản v1 `PUBLISHED`, `published_at = now()`, `content_hash = encode(sha256(convert_to(title || E'\n' || summary || E'\n' || content, 'UTF8')), 'hex')`. Nội dung tạm, mở đầu `content` bằng dòng `> BẢN NHÁP PHÁP LÝ — chờ chủ dự án/luật sư thay.` `summary` của LOCATION phải nêu: không chia sẻ vị trí thì không được tính là thành viên hoạt động của nhóm và không nhận thưởng nhóm.
6. Back-fill: `INSERT INTO user_consents (user_id, document_id, purpose, decision, source) SELECT u.global_id, d.global_id, 'LOCATION', 'GRANTED', 'ADMIN_MIGRATION' FROM users u CROSS JOIN consent_documents d WHERE d.purpose='LOCATION' AND d.version=1 AND u.default_location IS NOT NULL`.

`down`: xoá trigger/bảng/quyền theo thứ tự ngược.

- [ ] **Step 1: Viết `consent.check.ts` nhóm A (schema)** theo khung `test/broadcast.check.ts` (DB scratch `chantam_consent_check`, chạy migrations, `check()`/`expectReject()`):
  - A1: sau migrate có đúng 3 bản `PUBLISHED` v1, mỗi purpose một; `content_hash` khớp `computeConsentContentHash` (Task 3) — tạm so với sha256 tính bằng `node:crypto` trong script.
  - A2: `UPDATE consent_documents SET content='x'` trên bản PUBLISHED → reject chứa `consent_documents`.
  - A3: chèn bản `PUBLISHED` thứ hai cùng purpose → reject `UQ_consent_documents_one_published`.
  - A4: `UPDATE`/`DELETE` `user_consents` → reject.
  - A5: chèn `user_consents` purpose `LOCATION` trỏ document TERMS → reject.
  - A6: back-fill: tạo user có `default_location` TRƯỚC khi chạy migration này (chạy migrations tới 1804800000000, chèn 2 user — một có vị trí, một không — rồi chạy tiếp) → chỉ user có vị trí có 1 dòng `ADMIN_MIGRATION`.
  - A7: `consent.manage` có ở SUPER_ADMIN, POLICY_ADMIN, không ở AUDITOR; `consent.read` có ở cả ba.
- [ ] **Step 2: Chạy** `docker compose up -d --wait` (nếu Docker tắt: `Start-Process` Docker Desktop) rồi `npm run test:consent --workspace=@chantam.vn/chantam.core` — Expected: FAIL (bảng chưa có).
- [ ] **Step 3: Viết migration**, đăng ký trong `index.ts`.
- [ ] **Step 4: Chạy lại** — Expected: mọi dòng `OK`, exit 0.
- [ ] **Step 5: Commit** `feat(consent): bảng văn bản và sổ đồng ý, bản v1, back-fill vị trí`.

---

### Task 3: Repository + use case đồng ý của người dùng và Admin

**Files:**
- Create: `core/src/domain/ports/repository/consent.repository.ts` (+ export trong `index.ts`)
- Create: `core/src/infrastructure/repository/consent.repository.ts`; Modify: `repository.module.ts`
- Create: `core/src/infrastructure/repository/sql/consent-sql.ts`
- Create: `core/src/application/implementations/consent/consent-content-hash.ts`
- Create: `core/src/application/contracts/consent/{consent.contract.ts,index.ts}`
- Create: `core/src/application/implementations/consent/{consent.use-cases.ts,consent.use-cases.spec.ts,consent.module.ts}`; Modify: `application.module.ts`
- Create: `core/src/domain/exceptions/consent.exception.ts` (+ export)
- Modify: `core/test/consent.check.ts` (nhóm B)

**Interfaces — Produces:**
```ts
// consent-content-hash.ts
export function computeConsentContentHash(doc: { title: string; summary: string; content: string }): string;

// consent-sql.ts — không nhận tham số người dùng, purpose là hằng
export function latestConsentGrantedSql(userIdColumn: string, purpose: ConsentPurpose): string;
// trả: `(SELECT uc.decision FROM user_consents uc WHERE uc.user_id = ${userIdColumn}
//        AND uc.purpose = '${purpose}' ORDER BY uc.id DESC LIMIT 1) = 'GRANTED'`

// IConsentRepository (Symbol cùng tên)
findPublished(): Promise<IConsentDocumentRow[]>;                       // thứ tự ConsentPurposes
findDocument(documentId: string): Promise<IConsentDocumentRow | null>;
listDocuments(filter: { purpose?: ConsentPurpose; status?: ConsentDocumentStatus }): Promise<IConsentDocumentRow[]>;
createDraft(input: IConsentDocumentDraftInput & { contentHash: string; actorUserId: string }): Promise<IConsentDocumentRow>; // version = max+1
updateDraft(documentId: string, input: Partial<...> & { contentHash: string }): Promise<IConsentDocumentRow>;              // không DRAFT → ConsentDocumentNotDraftException
publish(documentId: string, actorUserId: string): Promise<IConsentDocumentRow>; // 1 tx: RETIRE bản cũ, PUBLISH bản này, ghi admin_audit_logs action 'consent_document.publish'
findLatestDecisions(userId: string): Promise<ILatestConsentDecision[]>;   // DISTINCT ON (purpose) ... ORDER BY purpose, id DESC
recordDecision(input: { userId: string; documentId: string; decision: ConsentDecision; source: ConsentSource; ipHash: string | null; deviceHash: string | null }): Promise<{ recorded: boolean }>;
  // 1 tx: SELECT ... FROM users WHERE global_id=$1 FOR UPDATE; đọc dòng mới nhất của purpose;
  // trùng (cùng decision VÀ cùng document_id) → { recorded: false };
  // WITHDRAWN + purpose LOCATION → UPDATE users SET default_location = NULL trong cùng tx.
listHistory(userId: string): Promise<IUserConsentHistoryItemDto[]>;      // id ASC, kèm version + content_hash
hasEffectiveConsent(userId: string, purpose: ConsentPurpose): Promise<boolean>; // dùng latestConsentGrantedSql
```
Use case (mỗi cái `IUseCase`, Symbol cùng tên, đăng ký trong `ConsentUseCaseModule` `@Global()`):
- `GetCurrentConsentDocumentsUseCase` → `IConsentDocumentDto[]`.
- `GetMyConsentsUseCase({ userId })` → `summarizeConsents(published, latest)`.
- `RecordMyConsentUseCase({ userId, consent, clientIp, deviceId? })` → `IMyConsentsDto` (trạng thái sau khi ghi). Quy tắc: document không có → `ConsentDocumentNotFoundException`; `granted:true` mà document không `PUBLISHED` → `ConsentDocumentOutdatedException`; `granted:false` với purpose bắt buộc → `ConsentNotWithdrawableException`; `granted:false` khi trạng thái hiện tại không phải GRANTED → không ghi, trả trạng thái; `granted:false` ghi `WITHDRAWN` trỏ document của lần GRANTED gần nhất (bỏ qua `documentId` client gửi nếu khác purpose → `ValidationFailedException`). `source='IN_APP'`.
- `ListConsentDocumentsUseCase`, `CreateConsentDocumentDraftUseCase`, `UpdateConsentDocumentDraftUseCase`, `PublishConsentDocumentUseCase`, `GetUserConsentHistoryUseCase`.

- [ ] **Step 1: Unit test `consent.use-cases.spec.ts`** (repository mock):
  - rút `TERMS_AND_PRIVACY` → `ConsentNotWithdrawableException`, `recordDecision` không được gọi.
  - đồng ý document `RETIRED` → `ConsentDocumentOutdatedException`.
  - rút LOCATION khi latest là `GRANTED` trên `l1` → `recordDecision` với `documentId:'l1'`, `decision:'WITHDRAWN'`, `source:'IN_APP'`.
  - rút PROMO khi chưa từng đồng ý → không gọi `recordDecision`.
  - `ipHash` = `hashSignupFingerprint('IP', clientIp, pepper)`.
  - create draft tính `contentHash` bằng `computeConsentContentHash`.
- [ ] **Step 2: Check DB nhóm B** trong `consent.check.ts` (gọi `ConsentRepository` thật):
  - B1: `recordDecision` GRANTED rồi GRANTED cùng document → lần 2 `recorded:false`, đúng 1 dòng.
  - B2: hai `recordDecision` WITHDRAWN LOCATION chạy `Promise.all` → đúng 1 dòng WITHDRAWN.
  - B3: rút LOCATION → `users.default_location IS NULL`.
  - B4: `publish` bản nháp v2 TERMS → v1 `RETIRED`, v2 `PUBLISHED`, có 1 dòng `admin_audit_logs`; `updateDraft` v2 sau đó → `ConsentDocumentNotDraftException`.
  - B5: `findLatestDecisions` trả dòng mới nhất; user back-fill rồi tự GRANTED `IN_APP` → `summarizeConsents(...).notices` rỗng.
  - B6: `hasEffectiveConsent` đúng sau GRANTED → WITHDRAWN → GRANTED.
- [ ] **Step 3: Chạy** `npm test --workspace=@chantam.vn/chantam.core -- consent` và `npm run test:consent …` — Expected: FAIL.
- [ ] **Step 4: Cài đặt**; trong check A1 thay sha256 tự tính bằng `computeConsentContentHash`.
- [ ] **Step 5: Chạy lại cả hai** — Expected: PASS / mọi `OK`.
- [ ] **Step 6: Commit** `feat(consent): repository và use case đồng ý`.

---

### Task 4: Đăng ký bắt buộc gửi đồng ý

**Files:**
- Modify: `core/src/infrastructure/controller/dto/auth/auth.dto.ts` (`RegisterDto.consents`, class `ConsentChoiceDto`)
- Modify: `core/src/application/implementations/auth/register-user.use-case.ts`
- Modify: `core/src/application/implementations/auth/register-user-referral.use-case.spec.ts`
- Modify: `core/src/domain/ports/repository/user.repository.ts`, `core/src/infrastructure/repository/user.repository.ts`
- Modify: `core/test/consent.check.ts` (nhóm C)

**Interfaces:**
- Consumes: `IConsentRepository.findPublished`, exceptions Task 3.
- Produces: `ICreateUserWithReferralParams.consents?: readonly { documentId: string; purpose: ConsentPurpose }[]` (chỉ các mục `granted:true`; mặc định rỗng để các check gọi thẳng repository không phải đổi) và `consentIpHash`/`consentDeviceHash` dùng lại `signupIpHash`/`signupDeviceHash`.

DTO: `@IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ConsentChoiceDto) consents` ; `ConsentChoiceDto { @IsUUID() documentId; @IsBoolean() granted }`. Swagger mô tả nguồn `documentId` và lỗi 400/409.

Use case, sau bước kiểm mã mời, TRƯỚC throttle:
1. `published = findPublished()`; map `documentId → doc`.
2. Mỗi phần tử: không có trong `published` → nếu `findDocument` thấy (RETIRED/DRAFT) thì `ConsentDocumentOutdatedException`, không thấy → `ConsentDocumentNotFoundException`. Trùng purpose → `ValidationFailedException(['consents: mỗi mục đích chỉ gửi một lần'])`.
3. Mục bắt buộc không có `granted:true` → `ConsentRequiredException`.
4. Truyền `consents` (granted) vào `createWithReferral`.

Repository, ngay sau khi INSERT user thành công (trước referral): `INSERT INTO user_consents (user_id, document_id, purpose, decision, source, ip_hash, device_hash) SELECT $1, d.global_id, d.purpose, 'GRANTED', 'REGISTRATION', $3, $4 FROM consent_documents d WHERE d.global_id = ANY($2::uuid[]) AND d.status = 'PUBLISHED'`; số dòng chèn khác số phần tử → ném `ConsentDocumentOutdatedException` (rollback cả tài khoản).

- [ ] **Step 1: Unit test** (thêm vào spec đăng ký; `Registration` mặc định gửi `consents` TERMS granted):
  - thiếu `consents` TERMS → `ConsentRequiredException`, `createWithReferral` không gọi.
  - TERMS `granted:false` → `ConsentRequiredException`.
  - document đã RETIRED → `ConsentDocumentOutdatedException`.
  - hai mục cùng purpose → `ValidationFailedException`.
  - TERMS + LOCATION granted, PROMO `granted:false` → `createWithReferral` nhận đúng 2 phần tử.
- [ ] **Step 2: Check DB nhóm C**: C1 `createWithReferral` với TERMS v1 → 1 dòng `REGISTRATION` có `ip_hash`; C2 công bố TERMS v2 rồi `createWithReferral` với v1 → `ConsentDocumentOutdatedException` và **không** có user (`SELECT count(*) FROM users WHERE global_id=…` = 0).
- [ ] **Step 3: Chạy** unit + `test:consent` — Expected: FAIL.
- [ ] **Step 4: Cài đặt.**
- [ ] **Step 5: Chạy lại** + `npm run test:group` và `test:group-acceptance` (gọi `createWithReferral` không có consents) — Expected: PASS/`OK`.
- [ ] **Step 6: Commit** `feat(auth): đăng ký bắt buộc đồng ý điều khoản theo phiên bản`.

---

### Task 5: Controller công khai, người dùng, Admin

**Files:**
- Create: `core/src/infrastructure/controller/dto/consent/consent.dto.ts`
- Create: `core/src/infrastructure/controller/api/consent/{consent-public.controller.ts,my-consent.controller.ts,admin-consent.controller.ts,consent.module.ts}`; Modify: `api.module.ts`
- Modify: `core/src/infrastructure/controller/api/public-route-inventory.spec.ts` (thêm `'GET /consent-documents/current'`)
- Modify: `core/src/infrastructure/controller/api/auth/auth.controller.ts` (truyền `deviceId` không đổi; chỉ cập nhật mô tả Swagger register)

Routes:
| Method | Path | Guard | Use case |
|---|---|---|---|
| GET | `/consent-documents/current` | `@Public()` | GetCurrentConsentDocuments |
| GET | `/me/consents` | đăng nhập | GetMyConsents |
| POST | `/me/consents` body `{ consent }` | đăng nhập | RecordMyConsent (lấy IP như register) |
| GET | `/admin/consent-documents?purpose=&status=` | `consent.read` | ListConsentDocuments |
| POST | `/admin/consent-documents` body `{ document }` | `consent.manage` | CreateDraft |
| PATCH | `/admin/consent-documents/:documentId` body `{ document }` | `consent.manage` | UpdateDraft |
| POST | `/admin/consent-documents/:documentId/publish` | `consent.manage` | Publish |
| GET | `/admin/users/:userId/consents` | `consent.read` | GetUserConsentHistory |

Mỗi route có `@ApiOperation` mô tả ý nghĩa pháp lý ngắn gọn và `@ApiErrorResponses` với mã Task 1.

- [ ] **Step 1: Cập nhật `public-route-inventory.spec.ts`** — Expected khi chạy: FAIL (route chưa có).
- [ ] **Step 2: Cài controller + DTO class-validator** (`@IsIn(ConsentPurposes)`, `@IsString() @Length(1, 200)` cho title, `Length(1,500)` summary, `Length(1,100000)` content).
- [ ] **Step 3: Chạy** `npm test --workspace=@chantam.vn/chantam.core` toàn bộ (gồm `body-wrapper-guard.spec`, route inventory) — Expected: PASS.
- [ ] **Step 4: Chạy** `npm run test:permission-inventory` và `test:admin-rbac` — Expected: `OK` (cả hai quyền đều có code kiểm).
- [ ] **Step 5: Commit** `feat(consent): API công khai, người dùng và Admin`.

---

### Task 6: Broadcast Admin chỉ gửi người đồng ý nhận

**Files:**
- Create: `core/src/infrastructure/repository/sql/broadcast-audience-filter.ts`
- Modify: `core/src/infrastructure/repository/lunar-holiday.repository.ts` (`findActiveUserIdsAfter`)
- Modify: `core/src/infrastructure/repository/notification-broadcast.repository.ts` (`countAudience`)
- Modify: `core/src/domain/ports/repository/lunar-holiday.repository.ts` (chữ ký)
- Modify: `core/src/application/implementations/notification/broadcast.use-cases.ts`, `core/src/application/implementations/lunar/notify-lunar-observance.use-case.ts` (+ spec của chúng nếu assert tham số)
- Modify: `core/test/broadcast.check.ts`, `core/test/lunar.check.ts`

**Interfaces — Produces:**
```ts
export function buildBroadcastAudienceFilter(
  audience: IBroadcastAudience,
  values: unknown[],                     // push tham số vào đây, trả SQL dùng $n tương ứng
  options: { requirePromotionalConsent: boolean },
): string;
// findActiveUserIdsAfter(params: { afterId; limit; audience?; requirePromotionalConsent: boolean })
```
Chuyển nguyên bộ lọc GROUP/AREA (giữ comment giải thích) vào hàm này; thêm `AND ${latestConsentGrantedSql('users.global_id','PROMOTIONAL_NOTIFICATIONS')}` khi option bật. `countAudience` luôn bật (chỉ broadcast dùng). Broadcast truyền `true`; lunar truyền `false`.

- [ ] **Step 1: Sửa check**: `broadcast.check.ts` — cho mọi user mẫu hiện có `PROMOTIONAL_NOTIFICATIONS` GRANTED (để các nhóm cũ giữ nguyên số), thêm nhóm mới: một user ACTIVE trong vùng **không** đồng ý → không có trong `countAudience` lẫn danh sách gửi; một user đồng ý rồi rút → cũng không. `lunar.check.ts` — thêm: user không có đồng ý nào vẫn nhận thông báo ngày lễ.
- [ ] **Step 2: Chạy** `npm run test:broadcast` và `test:lunar` — Expected: FAIL ở nhóm mới.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4: Chạy lại** + unit test broadcast/lunar — Expected: PASS/`OK`.
- [ ] **Step 5: Commit** `feat(notification): broadcast Admin chỉ gửi người đồng ý nhận`.

---

### Task 7: Vị trí mặc định cần đồng ý LOCATION

**Files:**
- Modify: `core/src/application/implementations/profile/update-own-profile.use-case.ts` (+ spec)

**Interfaces — Consumes:** `IConsentRepository.hasEffectiveConsent`, `LocationConsentRequiredException`.

Quy tắc: `profileUpdate.defaultLocation` khác `null`/`undefined` và `!hasEffectiveConsent(userId,'LOCATION')` → `LocationConsentRequiredException` trước mọi ghi. `null` luôn được.

- [ ] **Step 1: Unit test**: đặt vị trí khi chưa đồng ý → `LocationConsentRequiredException`, repository update không gọi; đặt `null` khi chưa đồng ý → thành công; đặt vị trí khi đã đồng ý → thành công; không gửi `defaultLocation` → không gọi `hasEffectiveConsent`.
- [ ] **Step 2: Chạy** — Expected: FAIL.
- [ ] **Step 3: Cài đặt** (inject `IConsentRepository`).
- [ ] **Step 4: Chạy** `npm test --workspace=@chantam.vn/chantam.core -- update-own-profile` + `npm run test:location-privacy` — Expected: PASS/`OK` (nếu check này đặt vị trí qua use case, cho user mẫu đồng ý LOCATION trước).
- [ ] **Step 5: Commit** `feat(profile): lưu vị trí mặc định cần đồng ý LOCATION`.

---

### Task 8: Seed, smoke, e2e, tài liệu, chạy đủ kiểm tra

**Files:**
- Create: `core/src/infrastructure/persistence/seeds/full/consents.ts`; Modify: `seed-full-data.ts` (mục `['đồng ý điều khoản', seedConsents]` ngay sau `seedPeople`)
- Modify: `core/test/seed-full.check.ts` nếu nó liệt kê bảng
- Modify: `core/test/chat-e2e.check.ts` (lấy `GET /consent-documents/current`, gửi TERMS)
- Modify: `scripts/smoke-test.sh` (gọi `GET /api/v1/consent-documents/current`, lấy `documentId` đầu tiên bằng `json_str` — TERMS đứng đầu — gửi `consents`; thêm ca đăng ký thiếu `consents` → 400; thêm `/api/v1/consent-documents/current` và `/api/v1/me/consents` vào danh sách route của docs)
- Modify: `docs/API.md` (mục Đăng ký + mục mới "Đồng ý điều khoản"), chạy `npm run docs:routes` để sinh lại `docs/API-ROUTES.md`
- Modify: `test/config-inventory.check.ts` chỉ nếu nó báo đỏ

Seed: mọi user mẫu có TERMS v1 `REGISTRATION`; user có `default_location` có LOCATION `GRANTED` (`IN_APP`); khoảng một nửa có PROMO; một user đã rút LOCATION (GRANTED rồi WITHDRAWN, `default_location` null). Idempotent bằng `WHERE NOT EXISTS`.

- [ ] **Step 1: Cài seed + sửa e2e/smoke/docs.**
- [ ] **Step 2: Chạy toàn bộ** (Docker bật, `LOG_LEVEL=debug` cho smoke):
  `npm run lint`, `npm test --workspace=@chantam.vn/chantam.core-lib`, `npm test --workspace=@chantam.vn/chantam.core`,
  `test:consent test:seed-full test:config-inventory test:permission-inventory test:admin-rbac test:broadcast test:lunar test:group test:group-acceptance test:location-privacy test:chat-e2e`, `npm run docs:routes:check`, `bash scripts/smoke-test.sh`.
  Expected: tất cả exit 0 / mọi dòng `OK`.
- [ ] **Step 3: Commit** `chore(consent): seed, smoke, e2e và tài liệu API`.
- [ ] **Step 4:** PR vào `develop` — mô tả phải ghi **thứ tự deploy: app mới gửi `consents` phải phát hành trước khi bản này lên production**, và văn bản v1 là bản nháp pháp lý.
