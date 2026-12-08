import type {
  IMyConsentItemDto,
  IMyConsentsDto,
} from '../dto/consent/consent.dto';

/**
 * Đồng ý xử lý dữ liệu theo từng mục đích (Luật 91/2025/QH15, NĐ 356/2025).
 *
 * Thứ tự trong mảng là thứ tự MỌI danh sách trả ra cho app — mục bắt buộc đứng đầu, để
 * client (và `scripts/smoke-test.sh`) lấy phần tử đầu là điều khoản chính.
 */
export const ConsentPurposes = [
  'TERMS_AND_PRIVACY',
  'LOCATION',
  'PROMOTIONAL_NOTIFICATIONS',
] as const;
export type ConsentPurpose = (typeof ConsentPurposes)[number];

/**
 * Mục đích bắt buộc là thuộc tính của CODE, không phải cấu hình: đổi nó là đổi hành vi
 * đăng ký, phải qua review chứ không bật tắt được ở Admin.
 */
export const RequiredConsentPurposes: readonly ConsentPurpose[] = [
  'TERMS_AND_PRIVACY',
];

export const ConsentDecisions = ['GRANTED', 'WITHDRAWN'] as const;
export type ConsentDecision = (typeof ConsentDecisions)[number];

export const ConsentSources = [
  'REGISTRATION',
  'IN_APP',
  /** Ghi bởi migration cho người dùng cũ đã tự lưu vị trí — không phải một lần bấm thật. */
  'ADMIN_MIGRATION',
] as const;
export type ConsentSource = (typeof ConsentSources)[number];

export const ConsentDocumentStatuses = [
  'DRAFT',
  'PUBLISHED',
  'RETIRED',
] as const;
export type ConsentDocumentStatus = (typeof ConsentDocumentStatuses)[number];

export const ConsentNotices = ['LOCATION_ASSUMED'] as const;
export type ConsentNotice = (typeof ConsentNotices)[number];

export function isConsentPurpose(value: unknown): value is ConsentPurpose {
  return (
    typeof value === 'string' &&
    (ConsentPurposes as readonly string[]).includes(value)
  );
}

export function isRequiredConsentPurpose(purpose: ConsentPurpose): boolean {
  return RequiredConsentPurposes.includes(purpose);
}

/** Dòng mới nhất của một (người dùng, mục đích) trong sổ `user_consents`. */
export interface ILatestConsentDecision {
  readonly purpose: ConsentPurpose;
  readonly documentId: string;
  readonly version: number;
  readonly decision: ConsentDecision;
  readonly source: ConsentSource;
  readonly decidedAt: Date;
}

/** Bản đang `PUBLISHED` của một mục đích. */
export interface ICurrentConsentDocumentRef {
  readonly purpose: ConsentPurpose;
  readonly documentId: string;
  readonly version: number;
}

/**
 * Trạng thái đồng ý hiện tại của một người.
 *
 * - Mục bắt buộc chỉ tính là đồng ý khi dòng mới nhất là `GRANTED` TRÊN bản đang công bố:
 *   đổi điều khoản là phải hỏi lại.
 * - Mục tuỳ chọn `GRANTED` một bản cũ vẫn hiệu lực — đổi văn bản không được lặng lẽ tắt quyền
 *   người dùng đã bật — nhưng báo `hasNewerVersion` để app có thể hỏi lại.
 * - `LOCATION_ASSUMED` khi trạng thái vị trí hiện tại do migration ghi, chưa do người dùng tự quyết.
 */
export function summarizeConsents(
  current: readonly ICurrentConsentDocumentRef[],
  latest: readonly ILatestConsentDecision[],
): IMyConsentsDto {
  const items: IMyConsentItemDto[] = ConsentPurposes.map((purpose) => {
    const required = isRequiredConsentPurpose(purpose);
    const published = current.find((doc) => doc.purpose === purpose);
    const last = latest.find((row) => row.purpose === purpose);
    if (!last)
      return {
        purpose,
        required,
        granted: false,
        documentId: null,
        version: null,
        decidedAt: null,
        hasNewerVersion: false,
      };

    const onCurrent = !published || published.documentId === last.documentId;
    const isGranted = last.decision === 'GRANTED';
    return {
      purpose,
      required,
      granted: isGranted && (onCurrent || !required),
      documentId: last.documentId,
      version: last.version,
      decidedAt: last.decidedAt,
      hasNewerVersion: Boolean(published && published.version > last.version),
    };
  });

  const pending = items
    .filter((entry) => entry.required && !entry.granted)
    .map((entry) => entry.purpose);

  const location = latest.find((row) => row.purpose === 'LOCATION');
  const notices: ConsentNotice[] =
    location?.source === 'ADMIN_MIGRATION' && location.decision === 'GRANTED'
      ? ['LOCATION_ASSUMED']
      : [];

  return { items, pending, notices };
}
