import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Banner Admin gắn được chiến dịch (08/12/2026, cách B "dropdown chọn chiến dịch").
 *
 * Trước đây `CHK_sponsor_banners_source_id` buộc `source_id` có ⇔ `source_type = 'CAMPAIGN'`,
 * nên banner Admin tạo tay chỉ gắn chiến dịch bằng chuỗi link — database không biết nó thuộc
 * chiến dịch nào, và chiến dịch đóng thì banner vẫn chạy. Giờ:
 *
 * - `CAMPAIGN`: BẮT BUỘC có `source_id` (đề xuất của chủ chiến dịch, như cũ).
 * - `ADMIN`: CÓ THỂ có `source_id` — banner nền tảng quảng bá một chiến dịch.
 * - `SPONSORED`: KHÔNG có — banner đối tác không thuộc chiến dịch nào.
 *
 * Dùng lại đúng khoá ngoại `FK_sponsor_banners_source_campaign`, không thêm cột. Không dùng
 * nguồn `CAMPAIGN` cho banner Admin: hàng đó lẫn vào danh sách đề xuất của chủ chiến dịch,
 * chiếm hạn mức của họ và họ sửa/xoá được.
 */
export class AdminBannerCampaignLink1805000000000 implements MigrationInterface {
  name = 'AdminBannerCampaignLink1805000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sponsor_banners"
        DROP CONSTRAINT "CHK_sponsor_banners_source_id",
        ADD CONSTRAINT "CHK_sponsor_banners_source_id" CHECK (
          CASE "source_type"
            WHEN 'CAMPAIGN' THEN "source_id" IS NOT NULL
            WHEN 'ADMIN' THEN true
            ELSE "source_id" IS NULL
          END
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Ràng buộc cũ không chứa được liên kết của banner ADMIN — bỏ liên kết (banner vẫn giữ
    // link `target_url`, chỉ mất phần database biết nó thuộc chiến dịch nào).
    await queryRunner.query(
      `UPDATE "sponsor_banners" SET "source_id" = NULL WHERE "source_type" = 'ADMIN'`,
    );
    await queryRunner.query(`
      ALTER TABLE "sponsor_banners"
        DROP CONSTRAINT "CHK_sponsor_banners_source_id",
        ADD CONSTRAINT "CHK_sponsor_banners_source_id"
          CHECK (("source_type" = 'CAMPAIGN') = ("source_id" IS NOT NULL))
    `);
  }
}
