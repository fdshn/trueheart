import { ISeedContext, Personas } from './seed-context';

/**
 * Sổ đồng ý điều khoản (08/12/2026).
 *
 * Chạy NGAY sau `seedPeople` để mọi người mẫu đã có đồng ý trước khi các phần sau dựng nhóm,
 * broadcast… — đúng như người thật phải đồng ý lúc đăng ký. Bảng `user_consents` không sửa/xoá
 * được (trigger), nên mỗi bước tự idempotent bằng `NOT EXISTS` theo (người, mục đích).
 *
 * Kịch bản:
 * - Mọi người: đồng ý `TERMS_AND_PRIVACY` lúc đăng ký.
 * - Người bị treo: từng đồng ý vị trí rồi RÚT — vị trí mặc định bị xoá theo.
 * - Người có vị trí mặc định: đồng ý `LOCATION`.
 * - Khoảng một nửa (chọn tất định theo id): đồng ý nhận thông báo quảng bá.
 */
export async function seedConsents(ctx: ISeedContext): Promise<void> {
  // Check dựng schema cũ hơn migration này (vd notification-target pha 1) vẫn gọi seed full.
  const [schema] = await ctx.q<{ ready: boolean }>(
    `SELECT to_regclass('public.user_consents') IS NOT NULL AS ready`,
  );
  if (!schema?.ready) return;

  const insertFor = (
    purpose: string,
    decision: 'GRANTED' | 'WITHDRAWN',
    source: string,
    who: string,
    params: unknown[] = [],
  ) =>
    ctx.q(
      `INSERT INTO user_consents (user_id, document_id, purpose, decision, source)
       SELECT person.global_id, doc.global_id, doc.purpose, '${decision}', '${source}'
         FROM users person
         JOIN consent_documents doc
           ON doc.purpose = '${purpose}' AND doc.status = 'PUBLISHED'
        WHERE ${who}`,
      params,
    );

  await insertFor(
    'TERMS_AND_PRIVACY',
    'GRANTED',
    'REGISTRATION',
    `NOT EXISTS (
       SELECT 1 FROM user_consents uc
        WHERE uc.user_id = person.global_id AND uc.purpose = 'TERMS_AND_PRIVACY'
     )`,
  );

  const noLocationRow = `NOT EXISTS (
    SELECT 1 FROM user_consents uc
     WHERE uc.user_id = person.global_id AND uc.purpose = 'LOCATION'
  )`;
  const [withdrawn] = await ctx.q<{ n: number }>(
    `SELECT count(*)::int AS n FROM user_consents
      WHERE user_id = $1 AND purpose = 'LOCATION'`,
    [Personas.suspended],
  );
  if (withdrawn.n === 0) {
    await insertFor(
      'LOCATION',
      'GRANTED',
      'IN_APP',
      `person.global_id = $1 AND ${noLocationRow}`,
      [Personas.suspended],
    );
    await insertFor(
      'LOCATION',
      'WITHDRAWN',
      'IN_APP',
      'person.global_id = $1',
      [Personas.suspended],
    );
    await ctx.q(
      `UPDATE users SET default_location = NULL WHERE global_id = $1`,
      [Personas.suspended],
    );
  }

  await insertFor(
    'LOCATION',
    'GRANTED',
    'IN_APP',
    `person.default_location IS NOT NULL AND ${noLocationRow}`,
  );

  await insertFor(
    'PROMOTIONAL_NOTIFICATIONS',
    'GRANTED',
    'IN_APP',
    `abs(hashtext(person.global_id::text)) % 2 = 0
       AND NOT EXISTS (
         SELECT 1 FROM user_consents uc
          WHERE uc.user_id = person.global_id
            AND uc.purpose = 'PROMOTIONAL_NOTIFICATIONS'
       )`,
  );
}
