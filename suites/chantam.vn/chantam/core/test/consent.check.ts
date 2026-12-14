/**
 * Đồng ý điều khoản sử dụng dữ liệu trên Postgres THẬT (08/12/2026).
 *
 * ## Vì sao cần DB thật
 *
 * Bằng chứng đồng ý chỉ có giá trị khi KHÔNG ai sửa được nó — kể cả code của chính mình. Ba
 * thứ giữ điều đó đều nằm trong database và mock không thấy:
 *
 * A. **Schema**: trigger chặn sửa văn bản đã công bố và chặn sửa/xoá sổ đồng ý, mỗi mục đích
 *    tối đa một bản `PUBLISHED`, back-fill vị trí cho người cũ, quyền Admin.
 * B. **Repository**: ghi trùng không sinh dòng, bấm rút hai lần cùng lúc chỉ ghi một dòng,
 *    rút LOCATION xoá vị trí trong cùng transaction, công bố đổi trạng thái nguyên tử.
 * C. **Đăng ký**: document vừa bị thay trong lúc đăng ký thì rollback cả tài khoản.
 */
import { summarizeConsents } from '@chantam.vn/chantam.core-lib/models';
import { resolveAllEntities } from '@chantam/service.persistency-lib';
import { config as loadEnvFile } from 'dotenv';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  ConsentDocumentNotDraftException,
  ConsentDocumentOutdatedException,
} from '../src/domain/exceptions';
import * as entities from '../src/infrastructure/entity';
import * as migrations from '../src/infrastructure/persistence/migrations';
import { ConsentRepository } from '../src/infrastructure/repository/consent.repository';
import { UserRepository } from '../src/infrastructure/repository/user.repository';

loadEnvFile({ path: '.env.local' });
loadEnvFile();

const ScratchDatabase = 'chantam_consent_check';
const ConsentMigration = 'UserDataConsent1804900000000';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(
    `  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`,
  );
  if (!ok) failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
}

async function expectReject(
  label: string,
  run: () => Promise<unknown>,
  fragment: string,
): Promise<void> {
  try {
    await run();
    check(label, false, 'không ném gì — ràng buộc không chặn');
  } catch (error) {
    const message = (error as Error).message;
    check(label, message.includes(fragment), message.slice(0, 120));
  }
}

function userId(index: number): string {
  return `c5000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function scratchSource(uri: string, withConsent: boolean): DataSource {
  const all = resolveAllEntities(migrations) as { name: string }[];
  return new DataSource({
    type: 'postgres',
    url: uri,
    entities: resolveAllEntities(entities),
    migrations: (withConsent
      ? all
      : all.filter(
          (migration) => migration.name !== ConsentMigration,
        )) as never,
    migrationsTableName: 'migrations',
    extra: { max: 10 },
  });
}

async function main(): Promise<void> {
  const baseUri = process.env.DATABASE_URI;
  if (!baseUri) throw new Error('Thiếu DATABASE_URI.');

  const adminUri = baseUri.replace(/\/[^/?]+(\?|$)/, '/postgres$1');
  const scratchUri = baseUri.replace(/\/[^/?]+(\?|$)/, `/${ScratchDatabase}$1`);

  const opened: DataSource[] = [];
  const admin = new DataSource({ type: 'postgres', url: adminUri });
  await admin.initialize();
  opened.push(admin);
  await admin.query(`DROP DATABASE IF EXISTS ${ScratchDatabase}`);
  await admin.query(`CREATE DATABASE ${ScratchDatabase}`);

  // Dựng tới TRƯỚC migration đồng ý, chèn người cũ, rồi mới chạy nó — đúng như production.
  const before = scratchSource(scratchUri, false);
  await before.initialize();
  await before.runMigrations();
  await before.query(
    `INSERT INTO users
       (global_id, username, password_hash, rank, status, default_location)
     VALUES ($1, 'cucovitri', 'x', 'MEMBER', 'ACTIVE',
             ST_SetSRID(ST_MakePoint(106.699, 10.7797), 4326)::geography)`,
    [userId(1)],
  );
  await before.query(
    `INSERT INTO users (global_id, username, password_hash, rank, status)
     VALUES ($1, 'cukhongvitri', 'x', 'MEMBER', 'ACTIVE')`,
    [userId(2)],
  );
  await before.destroy();

  const dataSource = scratchSource(scratchUri, true);
  await dataSource.initialize();
  opened.push(dataSource);
  await dataSource.runMigrations();
  console.log('Đã dựng schema trên database nháp\n');

  try {
    console.log('A. Schema');

    const published = await dataSource.query<
      {
        global_id: string;
        purpose: string;
        version: number;
        title: string;
        summary: string;
        content: string;
        content_hash: string;
      }[]
    >(
      `SELECT global_id, purpose, version, title, summary, content, content_hash
         FROM consent_documents WHERE status = 'PUBLISHED' ORDER BY purpose`,
    );
    check(
      'A1 có đúng 3 bản PUBLISHED v1, mỗi mục đích một bản',
      published.length === 3 &&
        published.every((doc) => doc.version === 1) &&
        new Set(published.map((doc) => doc.purpose)).size === 3,
      JSON.stringify(published.map((doc) => [doc.purpose, doc.version])),
    );
    check(
      'A1 content_hash = sha256(title \\n summary \\n content)',
      published.every(
        (doc) =>
          doc.content_hash ===
          sha256(`${doc.title}\n${doc.summary}\n${doc.content}`),
      ),
    );
    const terms = published.find((doc) => doc.purpose === 'TERMS_AND_PRIVACY');
    const location = published.find((doc) => doc.purpose === 'LOCATION');
    if (!terms || !location) throw new Error('thiếu bản v1');
    check(
      'A1 summary LOCATION nói rõ hệ quả với nhóm',
      location.summary.includes('nhóm'),
    );

    await expectReject(
      'A2 không sửa được nội dung bản đã công bố',
      () =>
        dataSource.query(
          `UPDATE consent_documents SET content = 'x' WHERE global_id = $1`,
          [terms.global_id],
        ),
      'consent_documents',
    );
    await expectReject(
      'A2 không xoá được bản đã công bố',
      () =>
        dataSource.query(`DELETE FROM consent_documents WHERE global_id = $1`, [
          terms.global_id,
        ]),
      'consent_documents',
    );
    await expectReject(
      'A3 mỗi mục đích tối đa một bản PUBLISHED',
      () =>
        dataSource.query(
          `INSERT INTO consent_documents
             (purpose, version, title, summary, content, content_hash, status, published_at)
           VALUES ('TERMS_AND_PRIVACY', 2, 't', 's', 'c', 'h', 'PUBLISHED', now())`,
        ),
      'UQ_consent_documents_one_published',
    );
    await expectReject(
      'A3 bản DRAFT không có published_at',
      () =>
        dataSource.query(
          `INSERT INTO consent_documents
             (purpose, version, title, summary, content, content_hash, status, published_at)
           VALUES ('TERMS_AND_PRIVACY', 2, 't', 's', 'c', 'h', 'DRAFT', now())`,
        ),
      'CHK_consent_documents_published_at',
    );

    const backfill = await dataSource.query<
      { user_id: string; purpose: string; decision: string; source: string }[]
    >(
      `SELECT user_id, purpose, decision, source FROM user_consents ORDER BY id`,
    );
    check(
      'A6 back-fill LOCATION chỉ cho người cũ có vị trí, nguồn ADMIN_MIGRATION',
      backfill.length === 1 &&
        backfill[0].user_id === userId(1) &&
        backfill[0].purpose === 'LOCATION' &&
        backfill[0].decision === 'GRANTED' &&
        backfill[0].source === 'ADMIN_MIGRATION',
      JSON.stringify(backfill),
    );

    await expectReject(
      'A4 không sửa được sổ đồng ý',
      () => dataSource.query(`UPDATE user_consents SET decision = 'WITHDRAWN'`),
      'user_consents',
    );
    await expectReject(
      'A4 không xoá được sổ đồng ý',
      () => dataSource.query(`DELETE FROM user_consents`),
      'user_consents',
    );
    await expectReject(
      'A5 purpose của dòng đồng ý phải khớp văn bản',
      () =>
        dataSource.query(
          `INSERT INTO user_consents (user_id, document_id, purpose, decision, source)
           VALUES ($1, $2, 'LOCATION', 'GRANTED', 'IN_APP')`,
          [userId(2), terms.global_id],
        ),
      'user_consents',
    );

    const grants = await dataSource.query<{ role: string; perm: string }[]>(
      `SELECT role.code AS role, permission.code AS perm
         FROM admin_role_permissions link
         JOIN admin_roles role ON role.id = link.role_id
         JOIN admin_permissions permission ON permission.id = link.permission_id
        WHERE permission.code LIKE 'consent.%'`,
    );
    const has = (role: string, perm: string) =>
      grants.some((row) => row.role === role && row.perm === perm);
    check(
      'A7 consent.manage cho SUPER_ADMIN, POLICY_ADMIN — không cho AUDITOR',
      has('SUPER_ADMIN', 'consent.manage') &&
        has('POLICY_ADMIN', 'consent.manage') &&
        !has('AUDITOR', 'consent.manage'),
    );
    check(
      'A7 consent.read cho SUPER_ADMIN, POLICY_ADMIN, AUDITOR',
      has('SUPER_ADMIN', 'consent.read') &&
        has('POLICY_ADMIN', 'consent.read') &&
        has('AUDITOR', 'consent.read'),
    );

    console.log('\nB. Repository');
    const consents = new ConsentRepository(dataSource.manager);
    await dataSource.query(
      `INSERT INTO users
         (global_id, username, password_hash, rank, status, default_location)
       VALUES ($1, 'moivitri', 'x', 'MEMBER', 'ACTIVE',
               ST_SetSRID(ST_MakePoint(106.7, 10.78), 4326)::geography),
              ($2, 'quantri', 'x', 'MEMBER', 'ACTIVE', NULL)`,
      [userId(3), userId(4)],
    );
    const countRows = async (user: string, purpose: string) =>
      Number(
        (
          await dataSource.query<{ total: string }[]>(
            `SELECT count(*)::text AS total FROM user_consents
              WHERE user_id = $1 AND purpose = $2`,
            [user, purpose],
          )
        )[0].total,
      );

    const first = await consents.recordDecision({
      userId: userId(3),
      documentId: location.global_id,
      decision: 'GRANTED',
      source: 'IN_APP',
      ipHash: 'ip',
      deviceHash: null,
    });
    const again = await consents.recordDecision({
      userId: userId(3),
      documentId: location.global_id,
      decision: 'GRANTED',
      source: 'IN_APP',
      ipHash: 'ip',
      deviceHash: null,
    });
    check(
      'B1 đồng ý trùng không sinh dòng mới',
      first.recorded &&
        !again.recorded &&
        (await countRows(userId(3), 'LOCATION')) === 1,
    );

    const withdrawTwice = await Promise.all(
      [1, 2].map(() =>
        consents.recordDecision({
          userId: userId(3),
          documentId: location.global_id,
          decision: 'WITHDRAWN',
          source: 'IN_APP',
          ipHash: null,
          deviceHash: null,
        }),
      ),
    );
    check(
      'B2 bấm rút hai lần cùng lúc chỉ ghi một dòng',
      withdrawTwice.filter((result) => result.recorded).length === 1 &&
        (await countRows(userId(3), 'LOCATION')) === 2,
      JSON.stringify(withdrawTwice),
    );
    const [afterWithdraw] = await dataSource.query<{ has: boolean }[]>(
      `SELECT default_location IS NOT NULL AS has FROM users WHERE global_id = $1`,
      [userId(3)],
    );
    check('B3 rút LOCATION xoá vị trí mặc định', afterWithdraw.has === false);

    const draft = await consents.createDraft({
      purpose: 'TERMS_AND_PRIVACY',
      title: 'Điều khoản v2',
      summary: 'Tóm tắt v2',
      content: 'Nội dung v2',
      contentHash: 'hash-v2',
      actorUserId: userId(4),
    });
    check('B4 bản nháp mới có version = max + 1', draft.version === 2);
    const updated = await consents.updateDraft(draft.documentId, {
      content: 'Nội dung v2 sửa',
      contentHash: 'hash-v2b',
    });
    check(
      'B4 sửa được bản nháp',
      updated.content === 'Nội dung v2 sửa' &&
        updated.contentHash === 'hash-v2b',
    );
    const publishedV2 = await consents.publish(draft.documentId, userId(4));
    const statuses = await dataSource.query<
      { version: number; status: string }[]
    >(
      `SELECT version, status FROM consent_documents
        WHERE purpose = 'TERMS_AND_PRIVACY' ORDER BY version`,
    );
    check(
      'B4 công bố v2 thì v1 RETIRED, v2 PUBLISHED',
      publishedV2.status === 'PUBLISHED' &&
        JSON.stringify(statuses) ===
          JSON.stringify([
            { version: 1, status: 'RETIRED' },
            { version: 2, status: 'PUBLISHED' },
          ]),
      JSON.stringify(statuses),
    );
    const audits = await dataSource.query<{ total: string }[]>(
      `SELECT count(*)::text AS total FROM admin_audit_logs
        WHERE action = 'consent_document.publish' AND resource_id = $1`,
      [draft.documentId],
    );
    check('B4 công bố ghi audit log', audits[0].total === '1');
    try {
      await consents.updateDraft(draft.documentId, {
        content: 'x',
        contentHash: 'x',
      });
      check('B4 sửa bản đã công bố bị chặn', false, 'không ném');
    } catch (error) {
      check(
        'B4 sửa bản đã công bố bị chặn',
        error instanceof ConsentDocumentNotDraftException,
        String(error),
      );
    }

    const legacyBefore = summarizeConsents(
      (await consents.findPublished()).map((row) => ({
        purpose: row.purpose,
        documentId: row.documentId,
        version: row.version,
      })),
      await consents.findLatestDecisions(userId(1)),
    );
    await consents.recordDecision({
      userId: userId(1),
      documentId: location.global_id,
      decision: 'GRANTED',
      source: 'IN_APP',
      ipHash: null,
      deviceHash: null,
    });
    const legacyAfter = summarizeConsents(
      (await consents.findPublished()).map((row) => ({
        purpose: row.purpose,
        documentId: row.documentId,
        version: row.version,
      })),
      await consents.findLatestDecisions(userId(1)),
    );
    check(
      'B5 người cũ tự đồng ý lại thì hết LOCATION_ASSUMED',
      legacyBefore.notices.includes('LOCATION_ASSUMED') &&
        legacyAfter.notices.length === 0,
      JSON.stringify([legacyBefore.notices, legacyAfter.notices]),
    );

    const promo = (await consents.findPublished()).find(
      (row) => row.purpose === 'PROMOTIONAL_NOTIFICATIONS',
    );
    if (!promo) throw new Error('thiếu PROMO');
    const effective: boolean[] = [];
    for (const decision of ['GRANTED', 'WITHDRAWN', 'GRANTED'] as const) {
      await consents.recordDecision({
        userId: userId(4),
        documentId: promo.documentId,
        decision,
        source: 'IN_APP',
        ipHash: null,
        deviceHash: null,
      });
      effective.push(
        await consents.hasEffectiveConsent(
          userId(4),
          'PROMOTIONAL_NOTIFICATIONS',
        ),
      );
    }
    check(
      'B6 hasEffectiveConsent theo dòng mới nhất',
      JSON.stringify(effective) === '[true,false,true]',
      JSON.stringify(effective),
    );
    const history = await consents.listHistory(userId(4));
    check(
      'B6 lịch sử đủ 3 dòng, kèm version và hash, không lộ băm',
      history.length === 3 &&
        history.every(
          (row) => row.version === 1 && row.contentHash.length === 64,
        ) &&
        !('ipHash' in history[0]),
    );

    console.log('\nC. Đăng ký');
    const users = new UserRepository(
      entities.UserEntity as never,
      dataSource.manager,
    );
    // B4 đã công bố TERMS v2: `draft` là bản hiện hành, `terms` (v1) đã RETIRED.
    await users.createWithReferral({
      globalId: userId(10),
      username: 'dangkymoi',
      passwordHash: 'x',
      signupIpHash: 'ip-hash',
      signupDeviceHash: 'device-hash',
      consents: [
        { documentId: draft.documentId, purpose: 'TERMS_AND_PRIVACY' },
      ],
    });
    const registered = await dataSource.query<
      { source: string; ip_hash: string | null; device_hash: string | null }[]
    >(
      `SELECT source, ip_hash, device_hash FROM user_consents WHERE user_id = $1`,
      [userId(10)],
    );
    check(
      'C1 đăng ký ghi một dòng REGISTRATION kèm băm IP/thiết bị',
      registered.length === 1 &&
        registered[0].source === 'REGISTRATION' &&
        registered[0].ip_hash === 'ip-hash' &&
        registered[0].device_hash === 'device-hash',
      JSON.stringify(registered),
    );

    try {
      await users.createWithReferral({
        globalId: userId(11),
        username: 'dangkymuon',
        passwordHash: 'x',
        consents: [
          { documentId: terms.global_id, purpose: 'TERMS_AND_PRIVACY' },
        ],
      });
      check(
        'C2 văn bản vừa bị thay thì không đăng ký được',
        false,
        'không ném',
      );
    } catch (error) {
      check(
        'C2 văn bản vừa bị thay thì không đăng ký được',
        error instanceof ConsentDocumentOutdatedException,
        String(error),
      );
    }
    const [orphan] = await dataSource.query<{ total: string }[]>(
      `SELECT count(*)::text AS total FROM users WHERE global_id = $1`,
      [userId(11)],
    );
    check('C2 và không còn tài khoản nào sót lại', orphan.total === '0');

    console.log('\nD. Chạy đua (soát cuối)');
    await dataSource.query(
      `INSERT INTO users (global_id, username, password_hash, rank, status)
       VALUES ($1, 'chuadongy', 'x', 'MEMBER', 'ACTIVE'),
              ($2, 'dongyroirut', 'x', 'MEMBER', 'ACTIVE')`,
      [userId(30), userId(31)],
    );
    const locationOf = async (user: string) =>
      (
        await dataSource.query<{ has: boolean }[]>(
          `SELECT default_location IS NOT NULL AS has FROM users WHERE global_id = $1`,
          [user],
        )
      )[0].has;
    const point = { lat: 10.78, lng: 106.7 };
    const grantLocation = (user: string) =>
      consents.recordDecision({
        userId: user,
        documentId: location.global_id,
        decision: 'GRANTED',
        source: 'IN_APP',
        ipHash: null,
        deviceHash: null,
      });
    const withdrawLocation = (user: string, documentId: string) =>
      consents.recordDecision({
        userId: user,
        documentId,
        decision: 'WITHDRAWN',
        source: 'IN_APP',
        ipHash: null,
        deviceHash: null,
      });

    const savedWithout = await consents.saveDefaultLocationIfConsented(
      userId(30),
      point,
    );
    const savedWithdrawn = await consents.saveDefaultLocationIfConsented(
      userId(3),
      point,
    );
    check(
      'D1 chưa đồng ý / đã rút thì KHÔNG lưu vị trí',
      !savedWithout &&
        !savedWithdrawn &&
        !(await locationOf(userId(30))) &&
        !(await locationOf(userId(3))),
    );
    await grantLocation(userId(31));
    const savedGranted = await consents.saveDefaultLocationIfConsented(
      userId(31),
      point,
    );
    check(
      'D1 đã đồng ý thì lưu vị trí',
      savedGranted && (await locationOf(userId(31))),
    );
    // Lưu và rút cùng lúc: thứ tự nào thì cuối cùng cũng không còn vị trí.
    const [, raced] = await Promise.all([
      withdrawLocation(userId(31), location.global_id),
      consents.saveDefaultLocationIfConsented(userId(31), point),
    ]);
    check(
      'D1 lưu chạy đua với rút không để sót vị trí',
      !(await locationOf(userId(31))),
      `save trả ${raced}`,
    );

    await grantLocation(userId(31));
    const locationDraft = await consents.createDraft({
      purpose: 'LOCATION',
      title: 'Vị trí v2',
      summary: 'Tóm tắt',
      content: 'Nội dung',
      contentHash: 'hash-loc-v2',
      actorUserId: userId(4),
    });
    await withdrawLocation(userId(31), locationDraft.documentId);
    const [withdrawRow] = await dataSource.query<{ document_id: string }[]>(
      `SELECT document_id FROM user_consents
        WHERE user_id = $1 AND purpose = 'LOCATION' ORDER BY id DESC LIMIT 1`,
      [userId(31)],
    );
    check(
      'D2 dòng rút trỏ đúng văn bản người đó đã đồng ý',
      withdrawRow.document_id === location.global_id,
      withdrawRow.document_id,
    );

    const termsDraft = (label: string) =>
      consents.createDraft({
        purpose: 'TERMS_AND_PRIVACY',
        title: `Điều khoản ${label}`,
        summary: 'Tóm tắt',
        content: `Nội dung ${label}`,
        contentHash: `hash-${label}`,
        actorUserId: userId(4),
      });
    const older = await termsDraft('cu');
    const newer = await termsDraft('moi');
    await consents.publish(newer.documentId, userId(4));
    await expectReject(
      'D3 không công bố được bản nháp cũ hơn bản đang hiệu lực',
      () => consents.publish(older.documentId, userId(4)),
      new ConsentDocumentOutdatedException().message,
    );
    const raceA = await termsDraft('dua-a');
    const raceB = await termsDraft('dua-b');
    const racedPublish = await Promise.allSettled([
      consents.publish(raceA.documentId, userId(4)),
      consents.publish(raceB.documentId, userId(4)),
    ]);
    const unexpected = racedPublish.filter(
      (result) =>
        result.status === 'rejected' &&
        !(result.reason instanceof ConsentDocumentOutdatedException),
    );
    const [publishedTerms] = await dataSource.query<{ total: string }[]>(
      `SELECT count(*)::text AS total FROM consent_documents
        WHERE purpose = 'TERMS_AND_PRIVACY' AND status = 'PUBLISHED'`,
    );
    check(
      'D3 công bố hai bản nháp cùng lúc không ra lỗi lạ, còn đúng một bản hiệu lực',
      unexpected.length === 0 && publishedTerms.total === '1',
      unexpected
        .map((result) => String((result as PromiseRejectedResult).reason))
        .join('; ')
        .slice(0, 160),
    );
  } finally {
    for (const source of opened.reverse())
      if (source.isInitialized) await source.destroy();
  }

  console.log(
    `\n${
      failures.length === 0
        ? 'Đồng ý điều khoản: văn bản đã công bố và sổ đồng ý không sửa được, mỗi mục đích một bản hiện hành, back-fill vị trí đúng người, quyền đúng vai'
        : `${failures.length} phép kiểm thất bại`
    }`,
  );
  if (failures.length > 0) {
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
