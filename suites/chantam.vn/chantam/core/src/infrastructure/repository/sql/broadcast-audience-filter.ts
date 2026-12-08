import { IBroadcastAudience } from '@chantam.vn/chantam.core-lib/models';
import { latestConsentGrantedSql } from './consent-sql';

/**
 * Mệnh đề lọc người nhận thông báo hàng loạt — MỘT chỗ cho cả đếm và gửi.
 *
 * `countAudience` (Admin thấy "sẽ gửi cho N người") và `findActiveUserIdsAfter` (thật sự gửi)
 * từng chép tay bộ lọc này ở hai nơi. Lệch nhau thì Admin thấy 1.200 rồi nhận báo cáo 800 —
 * `test:broadcast` nhóm 3 và 10 đo đúng điều đó. Giờ cả hai gọi hàm này.
 *
 * Đẩy tham số vào `values` (đã có sẵn các tham số của câu gọi) và trả SQL bắt đầu bằng `AND`,
 * hoặc chuỗi rỗng khi không lọc gì. Bảng ngoài phải đặt tên `users`.
 */
export function buildBroadcastAudienceFilter(
  audience: IBroadcastAudience,
  values: unknown[],
  options: { requirePromotionalConsent: boolean },
): string {
  const clauses: string[] = [];

  if (audience.type === 'GROUP') {
    values.push(audience.groupId);
    // `status = 'ACTIVE'` là BẮT BUỘC, và `test:broadcast` nhóm 7 bắt được 03/10 rằng
    // bản đầu thiếu nó.
    //
    // `group_memberships` giữ cả dòng của nhóm ĐÃ GIẢI TÁN (`DISSOLVED` — Owner xoá tài
    // khoản thì nhóm giải tán, theo CHỐT-05). `UQ_group_memberships_one_active_per_user`
    // chỉ ràng buộc dòng ACTIVE, nên dòng DISSOLVED nằm lại vĩnh viễn. Thiếu mệnh đề
    // này là gửi thông báo của một nhóm cho người mà nhóm đó **không còn tồn tại**.
    //
    // `EXISTS` chứ không `JOIN`: câu hỏi là "người này CÓ thuộc nhóm không", không phải
    // "có bao nhiêu hàng".
    clauses.push(`AND EXISTS (
      SELECT 1 FROM group_memberships member
       WHERE member.user_id = users.global_id
         AND member.group_id = $${values.length}
         AND member.status = 'ACTIVE'
    )`);
  } else if (audience.type === 'AREA') {
    values.push(audience.centerLng, audience.centerLat, audience.radiusMeters);
    // `ST_DWithin` trên `geography` nhận bán kính bằng MÉT — cùng hàm và cùng đơn vị
    // mà discovery dùng. Lưu ý thứ tự `ST_MakePoint(lng, lat)`: ngược lại là đổi toạ
    // độ Sài Gòn thành một điểm ngoài khơi Somalia, và truy vấn vẫn chạy.
    //
    // Người chưa đặt Vị trí mặc định (`default_location IS NULL`) KHÔNG nhận được —
    // đó là chủ ý: không biết họ ở đâu thì không thể nói họ ở trong vùng.
    clauses.push(`AND users.default_location IS NOT NULL
      AND ST_DWithin(
        users.default_location,
        ST_SetSRID(ST_MakePoint($${values.length - 2}, $${values.length - 1}), 4326)::geography,
        $${values.length}
      )`);
  }

  // Broadcast Admin là quảng bá: chỉ tới người đang đồng ý nhận (08/12/2026). Thông báo ngày
  // lễ thì không — nhắc lịch thuộc dịch vụ (quyết định Q2).
  if (options.requirePromotionalConsent)
    clauses.push(
      `AND ${latestConsentGrantedSql('users.global_id', 'PROMOTIONAL_NOTIFICATIONS')}`,
    );

  return clauses.join('\n');
}
