import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Banner nhiều ảnh + video (15/12): app hiển thị tối đa 2 ảnh + 1 video, tối thiểu 1 ảnh.
 *
 * `image_url` giữ nguyên là ảnh 1 (NOT NULL) để app cũ chỉ đọc `imageUrl` vẫn chạy, nên
 * không cần backfill. Ảnh 2 và video là hai cột có thể trống, cùng luật https như
 * `CHK_sponsor_banners_image_url`.
 */
export class BannerMultiMedia1805300000000 implements MigrationInterface {
  name = 'BannerMultiMedia1805300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sponsor_banners"
        ADD COLUMN "secondary_image_url" text NULL,
        ADD COLUMN "video_url" text NULL,
        ADD CONSTRAINT "CHK_sponsor_banners_secondary_image_url"
          CHECK ("secondary_image_url" IS NULL OR "secondary_image_url" LIKE 'https://%'),
        ADD CONSTRAINT "CHK_sponsor_banners_video_url"
          CHECK ("video_url" IS NULL OR "video_url" LIKE 'https://%')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sponsor_banners"
        DROP CONSTRAINT IF EXISTS "CHK_sponsor_banners_video_url",
        DROP CONSTRAINT IF EXISTS "CHK_sponsor_banners_secondary_image_url",
        DROP COLUMN IF EXISTS "video_url",
        DROP COLUMN IF EXISTS "secondary_image_url"
    `);
  }
}
