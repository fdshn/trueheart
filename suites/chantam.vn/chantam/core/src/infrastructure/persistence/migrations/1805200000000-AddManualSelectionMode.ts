import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thêm giá trị `MANUAL` vào `posts_selection_mode_enum`:
 * - `INSTANT`: trao ngay cho người đầu tiên.
 * - `OPTIMAL`: chờ xét 7 ngày, hệ thống tự chọn (không cho chủ bài chọn tay).
 * - `MANUAL`: chỉ hạng Kim Cương, chủ bài tự chọn người nhận trong 7 ngày.
 */
export class AddManualSelectionMode1805200000000
  implements MigrationInterface
{
  name = 'AddManualSelectionMode1805200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE "public"."posts_selection_mode_enum"
        ADD VALUE IF NOT EXISTS 'MANUAL'
    `);
  }

  public async down(): Promise<void> {
    // Postgres không hỗ trợ xoá giá trị khỏi enum một cách an toàn nếu đã có dữ liệu.
  }
}
