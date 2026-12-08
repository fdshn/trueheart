import { createHash } from 'node:crypto';

/**
 * Dấu vân tay nội dung của một phiên bản điều khoản.
 *
 * Cùng công thức với migration `1804900000000-UserDataConsent` (tính bằng `sha256()` của
 * Postgres) — `test:consent` A1 so hai bên. Đổi công thức là làm mọi bằng chứng cũ không
 * kiểm lại được nữa.
 */
export function computeConsentContentHash(doc: {
  title: string;
  summary: string;
  content: string;
}): string {
  return createHash('sha256')
    .update(`${doc.title}\n${doc.summary}\n${doc.content}`, 'utf8')
    .digest('hex');
}
