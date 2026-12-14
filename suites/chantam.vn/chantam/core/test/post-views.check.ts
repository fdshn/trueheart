/**
 * Số người đã xem bài trên Postgres THẬT (14/12/2026).
 *
 * - Lần đầu một người xem: `recordView` trả số mới, `view_count` tăng 1.
 * - Cùng người xem lại: trả `null`, không tăng.
 * - Mười lượt mở ĐỒNG THỜI của cùng một người chỉ tăng một lần.
 * - Bài đã xoá: không ghi, không tăng.
 * - Đếm lượt xem không đụng `updated_at` (khoá lạc quan của lượt sửa bài).
 * - Xoá tài khoản người xem: dòng `post_views` đi theo (CASCADE).
 *
 *   npm run test:post-views
 */
import { resolveAllEntities } from '@chantam/service.persistency-lib';
import { config as loadEnvFile } from 'dotenv';
import { DataSource } from 'typeorm';
import * as entities from '../src/infrastructure/entity';
import { PostEntity } from '../src/infrastructure/entity';
import * as migrations from '../src/infrastructure/persistence/migrations';
import { PostRepository } from '../src/infrastructure/repository/post.repository';

loadEnvFile({ path: '.env.local' });
loadEnvFile();

const ScratchDatabase = 'chantam_post_views_check';
const CategoryId = '30000000-0000-4000-8000-000000000001';
const Owner = '7d100000-0000-4000-8000-000000000001';
const Alice = '7d100000-0000-4000-8000-000000000002';
const Bob = '7d100000-0000-4000-8000-000000000003';
const Post = '7d200000-0000-4000-8000-000000000001';
const Deleted = '7d200000-0000-4000-8000-000000000002';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(
    `  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`,
  );
  if (!ok) failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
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

  const dataSource = new DataSource({
    type: 'postgres',
    url: scratchUri,
    entities: resolveAllEntities(entities),
    migrations: resolveAllEntities(migrations),
    migrationsTableName: 'migrations',
    // Mười lượt mở đồng thời cần mười kết nối thật, không xếp hàng trên một kết nối.
    extra: { max: 12 },
  });
  await dataSource.initialize();
  opened.push(dataSource);
  await dataSource.runMigrations();
  console.log('Đã dựng schema trên database nháp\n');

  try {
    const sql = (query: string, params: unknown[] = []) =>
      dataSource.query(query, params);
    for (const [id, username] of [
      [Owner, 'pv_owner'],
      [Alice, 'pv_alice'],
      [Bob, 'pv_bob'],
    ])
      await sql(
        `INSERT INTO users (global_id, username, password_hash, rank, status)
         VALUES ($1, $2, 'x', 'MEMBER', 'ACTIVE')`,
        [id, username],
      );
    for (const id of [Post, Deleted])
      await sql(
        `INSERT INTO posts
           (global_id, post_type, author_id, category_id, title, description,
            location, area_label, status, total_quantity, remaining_quantity,
            details, renewed_count, updated_at)
         VALUES ($1, 'OFFER', $2, $3, 'Bài kiểm lượt xem', 'Mô tả đủ dài cho bài kiểm lượt xem',
                 ST_SetSRID(ST_MakePoint(106.698, 10.7724), 4326)::geography,
                 'Quận 1', 'PUBLISHED', 1, 1, '{}'::jsonb, 0,
                 '2026-12-01T00:00:00Z')`,
        [id, Owner, CategoryId],
      );
    await sql(`UPDATE posts SET deleted_at = now() WHERE global_id = $1`, [
      Deleted,
    ]);

    const posts = new PostRepository(PostEntity as never, dataSource.manager);
    const countOf = async (id: string): Promise<number> => {
      const [row] = await sql(
        `SELECT view_count FROM posts WHERE global_id = $1`,
        [id],
      );
      return Number(row.view_count);
    };

    console.log('1. Mỗi người một lần');
    const fresh = await posts.recordView(Post, Alice);
    check('lần đầu Alice xem → trả 1', fresh === 1, String(fresh));
    const again = await posts.recordView(Post, Alice);
    check('Alice xem lại → null', again === null, String(again));
    check('view_count vẫn là 1', (await countOf(Post)) === 1);

    console.log('\n2. Mở đồng thời');
    const burst = await Promise.all(
      Array.from({ length: 10 }, () => posts.recordView(Post, Bob)),
    );
    const counted = burst.filter((value) => value !== null);
    check(
      'mười lượt mở đồng thời của Bob chỉ một lượt được tính',
      counted.length === 1 && counted[0] === 2,
      JSON.stringify(burst),
    );
    const [{ rows }] = await sql(
      `SELECT count(*)::int AS rows FROM post_views WHERE post_id = $1`,
      [Post],
    );
    check(
      'view_count khớp số dòng post_views',
      (await countOf(Post)) === rows,
      `${await countOf(Post)} / ${rows}`,
    );

    console.log('\n3. Bài đã xoá và updated_at');
    const onDeleted = await posts.recordView(Deleted, Alice);
    check('bài đã xoá → null', onDeleted === null, String(onDeleted));
    check('bài đã xoá không tăng', (await countOf(Deleted)) === 0);
    const [{ updated_at }] = await sql(
      `SELECT updated_at FROM posts WHERE global_id = $1`,
      [Post],
    );
    check(
      'đếm lượt xem không đụng updated_at',
      new Date(updated_at).toISOString() === '2026-12-01T00:00:00.000Z',
      new Date(updated_at).toISOString(),
    );

    console.log('\n4. Đọc qua entity');
    const loaded = await posts.findPublicByGlobalId(Post, Alice);
    check(
      'entity mang viewCount',
      loaded?.viewCount === 2,
      `${loaded?.viewCount}`,
    );

    console.log('\n5. Xoá tài khoản người xem');
    await sql(`DELETE FROM users WHERE global_id = $1`, [Bob]);
    const [{ left }] = await sql(
      `SELECT count(*)::int AS left FROM post_views WHERE viewer_id = $1`,
      [Bob],
    );
    check('dòng post_views của Bob đi theo tài khoản', left === 0);
  } finally {
    for (const source of opened.reverse())
      if (source.isInitialized) await source.destroy();
    const cleanup = new DataSource({ type: 'postgres', url: adminUri });
    await cleanup.initialize();
    await cleanup.query(`DROP DATABASE IF EXISTS ${ScratchDatabase}`);
    await cleanup.destroy();
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} kiểm tra hỏng:`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log('\nTất cả kiểm tra đều đạt.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
