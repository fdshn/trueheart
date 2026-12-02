import { PostTypes } from '@chantam.vn/chantam.core-lib/consts';
import { WantedMinimumConditions } from '@chantam.vn/chantam.core-lib/models';
import { ValidationFailedException } from '@chantam/service.common-lib/exception';

/**
 * Luật chung cho `minimumCondition` khi đăng và sửa bài (2026-12-02).
 *
 * - `undefined`: không gửi — luôn hợp lệ.
 * - Loại bài khác `WANTED` gửi (kể cả `null`) → 400, cùng lối `condition`.
 * - Giá trị ngoài `NEW`/`LIKE_NEW`/`USED` → 400 (DTO đã chặn, đây là chốt cho đường gọi khác).
 * - Giá trị khác `null` ở danh mục phi vật thể → 400. `isPhysical` thiếu = vật thể (cột mặc định `true`).
 */
export function assertWantedMinimumCondition(
  postType: PostTypes,
  minimumCondition: unknown,
  categoryIsPhysical: boolean | undefined,
): void {
  if (minimumCondition === undefined) return;
  if (postType !== PostTypes.WANTED)
    throw new ValidationFailedException([
      'minimumCondition chỉ áp dụng cho bài WANTED',
    ]);
  if (minimumCondition === null) return;
  if (
    !(WantedMinimumConditions as readonly unknown[]).includes(minimumCondition)
  )
    throw new ValidationFailedException([
      `minimumCondition phải là một trong ${WantedMinimumConditions.join(', ')}`,
    ]);
  if (categoryIsPhysical === false)
    throw new ValidationFailedException([
      'minimumCondition chỉ áp dụng cho danh mục vật thể',
    ]);
}
