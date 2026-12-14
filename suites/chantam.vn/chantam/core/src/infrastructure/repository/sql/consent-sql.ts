import { ConsentPurpose } from '@chantam.vn/chantam.core-lib/models';

/**
 * Điều kiện SQL "dòng đồng ý mới nhất của người này cho mục đích này là GRANTED".
 *
 * Dùng chung cho mọi truy vấn hàng loạt (đếm và chọn người nhận broadcast) để hai chỗ không
 * thể lệch nhau. `purpose` là hằng từ code, KHÔNG bao giờ là dữ liệu người dùng — nên chèn
 * thẳng chuỗi được; `userIdColumn` cũng vậy. Chạy trên `IDX_user_consents_latest`.
 */
export function latestConsentGrantedSql(
  userIdColumn: string,
  purpose: ConsentPurpose,
): string {
  return `(SELECT uc.decision FROM user_consents uc
            WHERE uc.user_id = ${userIdColumn} AND uc.purpose = '${purpose}'
            ORDER BY uc.id DESC LIMIT 1) = 'GRANTED'`;
}
