import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Số người đã xem bài đăng (14/12/2026).
 *
 * "Số NGƯỜI", không phải số lượt mở: mỗi tài khoản đã đăng nhập tính một lần cho mỗi bài,
 * chủ bài không tính, khách ẩn danh không tính (không có danh tính để khử trùng lặp).
 *
 * - `post_views` giữ ai đã xem — khoá chính `(post_id, viewer_id)` là thứ bảo đảm "một lần".
 * - `posts.view_count` là số đếm đọc thẳng ở feed, giống `reaction_count`: không COUNT(*)
 *   mỗi lần cuộn. Nó chỉ tăng trong CÙNG câu lệnh với lượt INSERT vào `post_views` thành
 *   công (CTE `ON CONFLICT DO NOTHING ... RETURNING`), nên hai con số không trôi lệch nhau.
 *
 * Tăng lượt xem KHÔNG đụng `updated_at` — cùng lý do với `blogs.view_count`, và ở đây còn
 * nặng hơn: `updated_at` là khoá lạc quan của lượt sửa bài, đụng vào là người đăng đang
 * sửa nhận 409 chỉ vì có người vừa mở bài.
 */
export class PostViews1805100000000 implements MigrationInterface {
  name = 'PostViews1805100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "posts"
        ADD COLUMN "view_count" int NOT NULL DEFAULT 0,
        ADD CONSTRAINT "CHK_posts_view_count" CHECK ("view_count" >= 0)
    `);

    await queryRunner.query(`
      CREATE TABLE "post_views" (
        "post_id" uuid NOT NULL,
        "viewer_id" uuid NOT NULL,
        "viewed_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_post_views" PRIMARY KEY ("post_id", "viewer_id"),
        CONSTRAINT "FK_post_views_post" FOREIGN KEY ("post_id") REFERENCES "posts"("global_id") ON DELETE CASCADE,
        CONSTRAINT "FK_post_views_viewer" FOREIGN KEY ("viewer_id") REFERENCES "users"("global_id") ON DELETE CASCADE
      )
    `);

    // Xoá tài khoản cascade theo `viewer_id`; không có chỉ mục là quét cả bảng mỗi lần xoá.
    await queryRunner.query(`
      CREATE INDEX "IDX_post_views_viewer" ON "post_views" ("viewer_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "post_views"`);
    await queryRunner.query(`
      ALTER TABLE "posts"
        DROP CONSTRAINT IF EXISTS "CHK_posts_view_count",
        DROP COLUMN IF EXISTS "view_count"
    `);
  }
}
