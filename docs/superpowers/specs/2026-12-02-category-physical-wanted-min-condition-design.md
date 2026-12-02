# Category vật thể / phi vật thể và chất lượng tối thiểu của bài xin đồ — thiết kế ngắn

Ngày: 2026-12-02 · Cỡ việc: thay đổi nhỏ

## Ý định

Admin quản trị bài xin đồ cần biết category nào là **vật thể** (món đồ cầm nắm được) hay **phi
vật thể** (công sức, dạy kèm, sửa đồ…). Người xin đồ vật thể được khai **chất lượng tối thiểu**
của món đồ họ chấp nhận. Lọc và thống kê theo hai trường này để đợt sau.

## Mục tiêu / không làm

- Làm: cờ vật thể trên category (Admin CMS tạo/sửa, mọi đường đọc category trả cờ); trường chất
  lượng tối thiểu trên bài `WANTED` (đăng, sửa, đọc).
- Không làm đợt này: bộ lọc và thống kê (Admin hay app); đối chiếu chất lượng của người cho với
  mức tối thiểu; loại category thứ ba.
- Tránh: sửa ngược bài cũ khi Admin đổi cờ category.

## Cách làm đã chọn (A)

| Cách | Đánh đổi | Chọn |
| --- | --- | --- |
| A. `categories.is_physical boolean`, chất lượng tối thiểu ở `posts.details.minimumCondition` | Đúng lối hiện có (trường riêng của loại bài nằm trong `details`, như `condition` của `OFFER`); ít đụng nhất; lọc sau này thêm index biểu thức | ✅ |
| B. `categories.item_kind` enum | Mở cho loại thứ ba nhưng hiện chỉ cần có/không; đổi boolean → enum sau này rẻ | |
| C. Cột `posts.minimum_condition` | Có CHECK ở DB, lọc nhanh, nhưng lệch lối `details` và chỉ dùng cho một loại bài | |

Người dùng chọn A. Category "cả hai" (vd. Học tập: sách + dạy kèm) thì tách category con.

## Thiết kế

**Category**
- Migration: `categories.is_physical boolean NOT NULL DEFAULT true` — category hiện có thành vật
  thể; Admin chỉnh lại các category phi vật thể.
- Admin tạo/sửa category nhận `isPhysical` (bỏ trống khi tạo = `true`; khi sửa = giữ nguyên).
- Mọi view category (cây công khai, danh sách Admin, chi tiết) trả `isPhysical` — app dùng để ẩn
  ô chất lượng.

**Bài Muốn xin (`WANTED`)**
- `minimumCondition` ∈ `NEW` · `LIKE_NEW` · `USED` (bộ `GiftPostConditions`, không gồm
  `NOT_APPLICABLE`), không bắt buộc. Lưu ở `details.minimumCondition`, khoá luôn có mặt, `null`
  = không yêu cầu ("đồ cũ cũng được"). Thứ tự: `NEW` > `LIKE_NEW` > `USED`.
- Đăng bài: category phi vật thể mà gửi `minimumCondition` → `400`; loại bài khác `WANTED` gửi
  → `400` (cùng lối `condition` hiện có).
- Sửa bài: `undefined` = giữ nguyên, `null` = xoá; đổi sang category phi vật thể thì
  `minimumCondition` được đặt về `null`; gửi kèm giá trị khác `null` cho category phi vật thể → `400`.
- Admin đổi cờ category không sửa bài đã đăng; chỉ áp cho lượt đăng/sửa sau đó.

**Khác**
- Seed đầy đủ: đánh dấu category dạng dịch vụ là phi vật thể (nếu có), thêm bài `WANTED` có
  `minimumCondition`; mọi thay đổi seed có rào schema như các seed khác.
- Docs: `API.md`, `DATABASE.md`, `API-ROUTES.md` (sinh lại nếu đổi route), `FEATURES.md`.

## Để người làm tự quyết

Tên migration, vị trí test, câu chữ thông báo lỗi, category nào trong seed là phi vật thể.
