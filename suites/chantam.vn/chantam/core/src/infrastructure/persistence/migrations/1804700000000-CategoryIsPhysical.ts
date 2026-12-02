import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Danh mục vật thể / phi vật thể (2026-12-02). Mặc định `true`: mọi danh mục có sẵn là món đồ;
 * Admin chỉnh lại các danh mục công sức / dịch vụ. Bài Muốn xin ở danh mục phi vật thể không
 * khai chất lượng tối thiểu.
 *
 * Ngoại lệ: danh mục chuẩn "Phi vật chất" (`…0010`, tạo ở `CreateCanonicalPosts`) đúng nghĩa là
 * phi vật thể — đặt sẵn `false` để không phải chờ Admin sửa tay. Không đụng bài nào.
 */
export class CategoryIsPhysical1804700000000 implements MigrationInterface {
  name = 'CategoryIsPhysical1804700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "categories" ADD COLUMN "is_physical" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `UPDATE "categories" SET "is_physical" = false
        WHERE "global_id" = '30000000-0000-4000-8000-000000000010'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "categories" DROP COLUMN IF EXISTS "is_physical"`,
    );
  }
}
