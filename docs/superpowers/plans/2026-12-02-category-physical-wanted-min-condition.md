# Category vật thể và chất lượng tối thiểu của bài xin đồ — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm cờ `isPhysical` cho category (Admin CMS tạo/sửa, mọi view category trả ra) và trường `minimumCondition` cho bài `WANTED` (đăng, sửa, đọc), có kiểm theo cờ của category.

**Architecture:** Cột `categories.is_physical` (migration mới) đi qua entity → mapper `toCategoryDto` → mọi đường đọc. `minimumCondition` lưu trong `posts.details` JSONB như `condition` của `OFFER`; `create-post`/`update-post` use case đọc `category.isPhysical` để nhận hay trả `400`. Không đổi route.

**Tech Stack:** NestJS 11 + Fastify, TypeORM (entity `CategoryEntity` + raw SQL), PostgreSQL, class-validator, Jest, ts-node real-DB checks.

**Spec:** docs/superpowers/specs/2026-12-02-category-physical-wanted-min-condition-design.md

Đường dẫn dưới đây tương đối với `suites/chantam.vn/chantam/`. `core` = `suites/chantam.vn/chantam/core`, `core-lib` = `suites/chantam.vn/chantam/core-lib`.

## Global Constraints

- Nhánh `feat/category-physical-wanted-condition` (tách từ `origin/develop`). Mỗi task một commit; commit message tiếng Việt, kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Không push khi user chưa bảo.
- Migration mới: `1804700000000-CategoryIsPhysical.ts`, export ở `core/src/infrastructure/persistence/migrations/index.ts`.
- `categories.is_physical boolean NOT NULL DEFAULT true`.
- `minimumCondition` ∈ `NEW` · `LIKE_NEW` · `USED` (giá trị của `GiftPostConditions`, KHÔNG gồm `NOT_APPLICABLE`); không bắt buộc; lưu `posts.details.minimumCondition`, khoá luôn có mặt với bài `WANTED` (`null` = không yêu cầu).
- Category phi vật thể (`isPhysical = false`) + `minimumCondition` khác `null` → `400 VALIDATION_FAILED`. Loại bài khác `WANTED` gửi `minimumCondition` → `400`.
- Sửa bài: `undefined` = giữ nguyên, `null` = xoá; đổi sang category phi vật thể thì `details.minimumCondition = null`.
- Admin đổi `isPhysical` KHÔNG sửa bài đã có.
- Seed (`core/src/infrastructure/persistence/seeds/full/*`) phải có rào schema (`information_schema.columns`) khi đụng cột mới — `test:notification-target` chạy seed trên schema cũ.
- Build core-lib trước khi test core: `npm run build --workspace=@chantam.vn/chantam.core-lib`.
- Unit: `npm run test --workspace=@chantam.vn/chantam.core -- <paths>`; real-DB: `npm run test:<name> --workspace=@chantam.vn/chantam.core` (Docker phải chạy).
- Cuối: `npm run docs:routes`, `npm run docs:errors`, rồi `docs:routes:check`, `docs:errors:check`, `lint:check`, `format:check` ở root.

## Review Focus

1. Bài `WANTED` sửa sang category phi vật thể mà KHÔNG gửi `minimumCondition` — giá trị cũ phải bị xoá, không còn "chất lượng tối thiểu" trên bài dịch vụ. (Task 2: test "đổi sang category phi vật thể xoá minimumCondition".)
2. Bài `WANTED` sửa sang category phi vật thể VÀ gửi `minimumCondition: 'NEW'` cùng lượt — phải `400`, không ghi gì. (Task 2.)
3. Bài cũ không có khoá `minimumCondition` trong `details` (đăng trước tính năng) — đọc ra không lỗi, sửa các trường khác không làm mất/hỏng `details`. (Task 2: test sửa `title` bài cũ giữ `details` như cũ.)
4. Category tạo qua Admin không gửi `isPhysical` — phải là `true`; PATCH không gửi `isPhysical` — giữ nguyên giá trị đang có. (Task 1.)
5. Gửi `NOT_APPLICABLE` làm `minimumCondition` — `400` ở DTO lẫn use case. (Task 2.)

---

### Task 1: Cờ `isPhysical` của category

**Files:**
- Create: `core/src/infrastructure/persistence/migrations/1804700000000-CategoryIsPhysical.ts`; Modify: `.../migrations/index.ts`
- Modify: `core/src/infrastructure/entity/category.entity.ts` (`@Column({ name: 'is_physical', type: 'boolean', default: true }) isPhysical: boolean`)
- Modify: `core-lib/src/models/category.ts`, entity interface `ICategoryEntity` (core-lib entities), `core-lib/src/dto/category/category.dto.ts` (`ICategoryDto.isPhysical: boolean`; `ICreateCategoryDto.isPhysical?: boolean`; `IUpdateCategoryDto.isPhysical?: boolean`)
- Modify: `core/src/application/implementations/category/category.mapper.ts` (`isPhysical: category.isPhysical`), `create-category.use-case.ts` (mặc định `true`), `update-category.use-case.ts` (`undefined` = giữ)
- Modify: `core/src/infrastructure/controller/dto/category/category.dto.ts` (`CreateCategoryDto`/`UpdateCategoryDto`: `@ApiPropertyOptional` + `@IsOptional() @IsBoolean() isPhysical?: boolean`; `CategoryDto`: `@ApiProperty() isPhysical: boolean` với mô tả "vật thể (món đồ) / phi vật thể (công sức, dịch vụ)")
- Test: `create-category.use-case.spec.ts`, `update-category.use-case.spec.ts`, `get-category-tree.use-case.spec.ts`, `core/test/category.check.ts`
- Docs: `docs/DATABASE.md` (bảng `categories`), `docs/API.md` (Admin category + cây category)

**Interfaces:**
- Produces: `ICategoryEntity.isPhysical: boolean`; `ICategoryDto.isPhysical: boolean` — Task 2 đọc `category.isPhysical` từ `categoryRepository.findOneBy(...)`.

- [ ] **Step 1: Failing unit tests**
  - create: "không gửi isPhysical → lưu true"; "gửi false → lưu false" (assert tham số `save`/`create` của repository có `isPhysical`).
  - update: "không gửi isPhysical → giữ giá trị cũ (false giữ false)"; "gửi true → đổi".
  - tree/mapper: "view category có isPhysical" (`toCategoryDto(entity).isPhysical === entity.isPhysical`).
- [ ] **Step 2: Run** `npm run test --workspace=@chantam.vn/chantam.core -- src/application/implementations/category` → FAIL (thiếu trường).
- [ ] **Step 3: Failing real-DB check** (`core/test/category.check.ts`, mục mới): sau `runMigrations`, category seed sẵn `30000000-0000-4000-8000-000000000001` có `is_physical = true`; `UPDATE … SET is_physical = NULL` bị NOT NULL chặn; repository đọc ra `isPhysical`.
- [ ] **Step 4: Run** `npm run test:category --workspace=@chantam.vn/chantam.core` → FAIL (cột chưa có).
- [ ] **Step 5: Implement** migration (up: `ALTER TABLE "categories" ADD COLUMN "is_physical" boolean NOT NULL DEFAULT true`; down: drop column), entity, core-lib types, mapper, use cases, DTO.
- [ ] **Step 6: Run** unit (Step 2) + `test:category` + `test:seed-full` + `test:notification-target` → PASS.
- [ ] **Step 7: Docs** DATABASE.md, API.md. `npm run docs:routes`.
- [ ] **Step 8: Commit**
  ```
  git add -A suites/chantam.vn/chantam docs
  git commit -m "feat(category): cờ vật thể / phi vật thể cho category (migration 1804700000000)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

### Task 2: `minimumCondition` của bài Muốn xin

**Files:**
- Modify: `core-lib/src/models/post.ts` — `WantedMinimumConditions = [GiftPostConditions.NEW, GiftPostConditions.LIKE_NEW, GiftPostConditions.USED] as const` và `type WantedMinimumCondition`
- Modify: contract lệnh tạo/sửa bài (`ICreatePostCommand['post']`, `IUpdatePostDto`/lệnh sửa trong core-lib dto post) — `minimumCondition?: WantedMinimumCondition | null`
- Modify: `core/src/application/implementations/post/create-post.use-case.ts` (`buildPostDetails` nhánh `WANTED` thêm `minimumCondition: post.minimumCondition ?? null`; kiểm loại bài và `category.isPhysical`)
- Modify: `core/src/application/implementations/post/update-post.use-case.ts` (kiểm như trên với category ĐÍCH — category mới nếu đổi, không thì category hiện tại; ghi `details.minimumCondition` theo luật Global Constraints)
- Modify: `core/src/infrastructure/controller/dto/post/create-post.dto.ts`, `update-post.dto.ts` — `@ApiPropertyOptional({ enum: WantedMinimumConditions, nullable: true })`, `@IsOptional() @IsIn(WantedMinimumConditions)`; update cho phép `null`
- Test: `create-post.use-case.spec.ts`, `update-post.use-case.spec.ts`, DTO specs (`create-post-generic-mvp.dto.spec.ts`, `update-post.dto.spec.ts`)
- Docs: `docs/API.md` (đăng/sửa bài Muốn xin), `docs/FEATURES.md`

**Interfaces:**
- Consumes: `ICategoryEntity.isPhysical` (Task 1).
- Produces: `details.minimumCondition: 'NEW' | 'LIKE_NEW' | 'USED' | null` trên bài `WANTED` — app đọc ở `post.details`.

- [ ] **Step 1: Failing tests** (use case, mock `categoryRepository.findOneBy` trả category `isPhysical` true/false):
  - create: "WANTED + category vật thể + LIKE_NEW → details.minimumCondition = 'LIKE_NEW'"; "WANTED không gửi → details.minimumCondition = null (khoá có mặt)"; "WANTED + category phi vật thể + NEW → 400, không lưu"; "OFFER gửi minimumCondition → 400"; "NOT_APPLICABLE → 400".
  - update: "đổi sang category phi vật thể (không gửi minimumCondition) → details.minimumCondition = null"; "đổi sang phi vật thể + gửi NEW → 400, không lưu"; "gửi null → xoá"; "không gửi, giữ category → giữ nguyên"; "bài cũ không có khoá minimumCondition, sửa title → details giữ nguyên, không lỗi".
  - DTO: `minimumCondition: 'NOT_APPLICABLE'` → lỗi validate; `'USED'` → hợp lệ; update nhận `null`.
- [ ] **Step 2: Run** `npm run test --workspace=@chantam.vn/chantam.core -- src/application/implementations/post src/infrastructure/controller/dto/post` → FAIL.
- [ ] **Step 3: Implement** (build core-lib trước). Thông báo lỗi: `'minimumCondition chỉ áp dụng cho bài WANTED'`, `'minimumCondition chỉ áp dụng cho danh mục vật thể'`.
- [ ] **Step 4: Run** Step 2 → PASS; thêm `test:post-status`, `test:gift-request-quantity`, `test:acceptance` → PASS (bài WANTED vẫn tạo/sửa được qua đường thật).
- [ ] **Step 5: Docs** API.md, FEATURES.md.
- [ ] **Step 6: Commit**
  ```
  git add -A suites/chantam.vn/chantam docs
  git commit -m "feat(post): chất lượng tối thiểu cho bài Muốn xin, chặn ở danh mục phi vật thể" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

### Task 3: Seed, kiểm toàn bộ

**Files:**
- Modify: `core/src/infrastructure/persistence/seeds/full/gifting.ts` — bài WANTED `post(10)` (xe lăn) có `details: { requirements: null, availableDay: <giá trị mặc định đang dùng>, minimumCondition: 'USED' }` (giữ đúng các khoá mà `create-post` ghi cho WANTED); thêm một category con phi vật thể "Giúp đỡ công sức" (`is_physical = false`, `post_types` gồm `WANTED`) và một bài WANTED thuộc nó với `minimumCondition: null` — cả hai có rào `information_schema.columns` cho cột `is_physical`
- Test: `core/test/seed-full.check.ts` (nếu nó đếm category/post theo con số cố định thì cập nhật), `test:notification-target`

- [ ] **Step 1: Failing check**: thêm vào `seed-full.check.ts` "có ít nhất một category phi vật thể" và "có bài WANTED mang details.minimumCondition" → chạy `test:seed-full` → FAIL.
- [ ] **Step 2: Implement** seed.
- [ ] **Step 3: Run** `test:seed-full`, `test:notification-target` → PASS.
- [ ] **Step 4: Toàn bộ kiểm tra**: mọi `test:*` trong `core/package.json` (trừ `test:watch`, `test:cov`; `test:chat-e2e` cần service chạy; `npm run migration:run` cho DB dev trước `test:config-inventory`), unit core (`npx jest --maxWorkers=2`), `npx lerna run test --ignore @chantam.vn/chantam.core`, `npm run build`, `scripts/smoke-cli.sh`, `CORE_LOG=<log> scripts/smoke-test.sh http://localhost:3000`, `docs:*:check`, `lint:check`, `format:check` → tất cả PASS.
- [ ] **Step 5: Commit**
  ```
  git add -A suites/chantam.vn/chantam docs
  git commit -m "chore(seed): danh mục phi vật thể và bài xin đồ có chất lượng tối thiểu" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```
