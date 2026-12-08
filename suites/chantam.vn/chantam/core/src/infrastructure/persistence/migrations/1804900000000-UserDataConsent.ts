import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Đồng ý điều khoản sử dụng dữ liệu (08/12/2026) —
 * `docs/superpowers/specs/2026-12-08-user-data-consent-design.md`.
 *
 * ## Hai bảng, hai loại bất biến
 *
 * - `consent_documents`: văn bản theo phiên bản. Đã công bố thì nội dung KHÔNG sửa được —
 *   người dùng đã đồng ý đúng câu chữ đó, sửa là xoá bằng chứng. Đổi nội dung = phiên bản mới.
 * - `user_consents`: sổ ghi. Chỉ thêm, không sửa, không xoá; rút lại là một dòng `WITHDRAWN`.
 *   Mỗi dòng trỏ KHOÁ NGOẠI tới đúng phiên bản, nên chứng minh được người dùng đồng ý nội dung nào.
 *
 * Cả hai bất biến giữ bằng trigger chứ không bằng quy ước trong code: bằng chứng chỉ có giá trị
 * khi chính hệ thống cũng không lặng lẽ sửa được nó.
 *
 * ## Back-fill vị trí (quyết định Q1 = a)
 *
 * Người cũ đã TỰ nhập vị trí mặc định cho đúng mục đích này, nên ghi nhận `LOCATION` `GRANTED`
 * nguồn `ADMIN_MIGRATION`. App báo cho họ (`LOCATION_ASSUMED`) và cho tắt. Không có dòng này
 * thì nhóm, affiliate, gợi ý quanh đây và broadcast theo vùng gãy ngay với mọi người cũ.
 */
export class UserDataConsent1804900000000 implements MigrationInterface {
  name = 'UserDataConsent1804900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "consent_documents" (
        "global_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "purpose" text NOT NULL,
        "version" integer NOT NULL,
        "title" text NOT NULL,
        "summary" text NOT NULL,
        "content" text NOT NULL,
        "content_hash" text NOT NULL,
        "status" text NOT NULL DEFAULT 'DRAFT',
        "published_at" timestamptz,
        "created_by" uuid REFERENCES "users"("global_id") ON DELETE SET NULL,
        "published_by" uuid REFERENCES "users"("global_id") ON DELETE SET NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_consent_documents_purpose"
          CHECK ("purpose" IN ('TERMS_AND_PRIVACY', 'LOCATION', 'PROMOTIONAL_NOTIFICATIONS')),
        CONSTRAINT "CHK_consent_documents_status"
          CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'RETIRED')),
        CONSTRAINT "CHK_consent_documents_version" CHECK ("version" > 0),
        CONSTRAINT "CHK_consent_documents_published_at"
          CHECK (("status" = 'DRAFT') = ("published_at" IS NULL)),
        CONSTRAINT "UQ_consent_documents_purpose_version" UNIQUE ("purpose", "version")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_consent_documents_one_published"
        ON "consent_documents" ("purpose") WHERE "status" = 'PUBLISHED'
    `);
    await queryRunner.query(`
      CREATE FUNCTION enforce_consent_document_immutability() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF OLD.status <> 'DRAFT' THEN
            RAISE EXCEPTION 'consent_documents: không xoá được văn bản đã công bố (%)', OLD.global_id;
          END IF;
          RETURN OLD;
        END IF;

        IF OLD.status <> 'DRAFT' AND (
             NEW.purpose IS DISTINCT FROM OLD.purpose
          OR NEW.version IS DISTINCT FROM OLD.version
          OR NEW.title IS DISTINCT FROM OLD.title
          OR NEW.summary IS DISTINCT FROM OLD.summary
          OR NEW.content IS DISTINCT FROM OLD.content
          OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
          OR NEW.published_at IS DISTINCT FROM OLD.published_at
        ) THEN
          RAISE EXCEPTION 'consent_documents: văn bản đã công bố không sửa được (%)', OLD.global_id;
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
             (OLD.status = 'DRAFT' AND NEW.status = 'PUBLISHED')
          OR (OLD.status = 'PUBLISHED' AND NEW.status = 'RETIRED')
        ) THEN
          RAISE EXCEPTION 'consent_documents: không chuyển được % -> %', OLD.status, NEW.status;
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TRG_consent_documents_immutable"
        BEFORE UPDATE OR DELETE ON "consent_documents"
        FOR EACH ROW EXECUTE FUNCTION enforce_consent_document_immutability()
    `);

    await queryRunner.query(`
      CREATE TABLE "user_consents" (
        "id" bigserial PRIMARY KEY,
        "user_id" uuid NOT NULL REFERENCES "users"("global_id") ON DELETE RESTRICT,
        "document_id" uuid NOT NULL REFERENCES "consent_documents"("global_id") ON DELETE RESTRICT,
        "purpose" text NOT NULL,
        "decision" text NOT NULL,
        "source" text NOT NULL,
        "ip_hash" text,
        "device_hash" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_user_consents_decision" CHECK ("decision" IN ('GRANTED', 'WITHDRAWN')),
        CONSTRAINT "CHK_user_consents_source"
          CHECK ("source" IN ('REGISTRATION', 'IN_APP', 'ADMIN_MIGRATION'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_user_consents_latest"
        ON "user_consents" ("user_id", "purpose", "id" DESC)
    `);
    await queryRunner.query(`
      CREATE FUNCTION enforce_user_consent_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'user_consents: sổ đồng ý chỉ được ghi thêm, không sửa/xoá';
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TRG_user_consents_append_only"
        BEFORE UPDATE OR DELETE ON "user_consents"
        FOR EACH ROW EXECUTE FUNCTION enforce_user_consent_append_only()
    `);
    // `purpose` chép từ văn bản để truy vấn trạng thái không phải JOIN; trigger giữ hai bên khớp.
    await queryRunner.query(`
      CREATE FUNCTION enforce_user_consent_purpose_match() RETURNS trigger AS $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM consent_documents
           WHERE global_id = NEW.document_id AND purpose = NEW.purpose
        ) THEN
          RAISE EXCEPTION 'user_consents: purpose % không khớp văn bản %', NEW.purpose, NEW.document_id;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TRG_user_consents_purpose_match"
        BEFORE INSERT ON "user_consents"
        FOR EACH ROW EXECUTE FUNCTION enforce_user_consent_purpose_match()
    `);

    await queryRunner.query(`
      INSERT INTO admin_permissions (code, description) VALUES
        ('consent.manage', 'Soạn và công bố văn bản điều khoản sử dụng dữ liệu'),
        ('consent.read', 'Xem văn bản điều khoản và lịch sử đồng ý của người dùng')
      ON CONFLICT (code) DO NOTHING
    `);
    await queryRunner.query(`
      INSERT INTO admin_role_permissions (role_id, permission_id)
      SELECT role.id, permission.id
      FROM admin_roles role
      CROSS JOIN admin_permissions permission
      WHERE (permission.code = 'consent.manage'
             AND role.code IN ('SUPER_ADMIN', 'POLICY_ADMIN'))
         OR (permission.code = 'consent.read'
             AND role.code IN ('SUPER_ADMIN', 'POLICY_ADMIN', 'AUDITOR'))
      ON CONFLICT DO NOTHING
    `);

    // Bản v1 — NỘI DUNG TẠM. Hash tính bằng đúng công thức của `computeConsentContentHash`.
    const draftNote = '> BẢN NHÁP PHÁP LÝ — chờ chủ dự án/luật sư thay.\n\n';
    const documents: [string, string, string, string][] = [
      [
        'TERMS_AND_PRIVACY',
        'Điều khoản sử dụng và Chính sách xử lý dữ liệu cá nhân',
        'Tôi đồng ý Điều khoản sử dụng và cho Chân Tâm xử lý dữ liệu cá nhân cần thiết để vận hành tài khoản: đăng bài, nhắn tin, trao tặng và nhận đồ.',
        `${draftNote}Chân Tâm thu thập và xử lý tên đăng nhập, thông tin hồ sơ, nội dung bài đăng, tin nhắn và lịch sử trao tặng để cung cấp dịch vụ. Dữ liệu không được bán cho bên thứ ba. Người dùng có quyền xem, sửa, yêu cầu xoá dữ liệu và xoá tài khoản bất kỳ lúc nào.`,
      ],
      [
        'LOCATION',
        'Chia sẻ vị trí mặc định',
        'Cho phép lưu vị trí mặc định để gợi ý đồ quanh bạn và nhận thông báo theo khu vực. Nếu không chia sẻ, bạn sẽ không được tính là thành viên hoạt động của nhóm và không nhận thưởng nhóm.',
        `${draftNote}Vị trí mặc định do bạn tự đặt được lưu để tìm bài đăng gần bạn, gửi thông báo theo khu vực và tính thành viên hoạt động của nhóm theo bán kính. Rút đồng ý thì vị trí mặc định bị xoá ngay.`,
      ],
      [
        'PROMOTIONAL_NOTIFICATIONS',
        'Nhận thông báo từ Chân Tâm',
        'Cho phép Chân Tâm gửi thông báo về chiến dịch, sự kiện và tin tức. Thông báo về giao dịch và tin nhắn của bạn vẫn được gửi.',
        `${draftNote}Thông báo quảng bá do quản trị viên gửi tới toàn bộ, theo nhóm hoặc theo khu vực. Bạn có thể tắt bất kỳ lúc nào trong phần cài đặt.`,
      ],
    ];
    for (const [purpose, title, summary, content] of documents) {
      await queryRunner.query(
        `INSERT INTO consent_documents
           (purpose, version, title, summary, content, content_hash, status, published_at)
         VALUES ($1, 1, $2, $3, $4,
                 encode(sha256(convert_to($2 || E'\\n' || $3 || E'\\n' || $4, 'UTF8')), 'hex'),
                 'PUBLISHED', now())`,
        [purpose, title, summary, content],
      );
    }

    await queryRunner.query(`
      INSERT INTO user_consents (user_id, document_id, purpose, decision, source)
      SELECT person.global_id, doc.global_id, 'LOCATION', 'GRANTED', 'ADMIN_MIGRATION'
      FROM users person
      CROSS JOIN consent_documents doc
      WHERE doc.purpose = 'LOCATION' AND doc.version = 1
        AND person.default_location IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM admin_role_permissions
      WHERE permission_id IN (
        SELECT id FROM admin_permissions WHERE code IN ('consent.manage', 'consent.read')
      )
    `);
    await queryRunner.query(
      `DELETE FROM admin_permissions WHERE code IN ('consent.manage', 'consent.read')`,
    );
    await queryRunner.query('DROP TABLE "user_consents"');
    await queryRunner.query(
      'DROP FUNCTION enforce_user_consent_purpose_match()',
    );
    await queryRunner.query('DROP FUNCTION enforce_user_consent_append_only()');
    await queryRunner.query('DROP TABLE "consent_documents"');
    await queryRunner.query(
      'DROP FUNCTION enforce_consent_document_immutability()',
    );
  }
}
