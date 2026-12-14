import type {
  IAdminConsentDocumentDto,
  IConsentDocumentDraftInput,
  IUserConsentHistoryItemDto,
} from '@chantam.vn/chantam.core-lib/dto';
import type {
  ConsentDecision,
  ConsentDocumentStatus,
  ConsentPurpose,
  ConsentSource,
  ILatestConsentDecision,
} from '@chantam.vn/chantam.core-lib/models';

/** Một phiên bản văn bản điều khoản — cùng hình dạng với DTO Admin. */
export type IConsentDocumentRow = IAdminConsentDocumentDto;

export interface IRecordConsentDecisionParams {
  readonly userId: string;
  readonly documentId: string;
  readonly decision: ConsentDecision;
  readonly source: ConsentSource;
  /** Đã băm bằng `hashSignupFingerprint` — không bao giờ là IP thô. */
  readonly ipHash: string | null;
  readonly deviceHash: string | null;
}

export interface IConsentRepository {
  /** Bản đang `PUBLISHED` của mỗi mục đích, theo thứ tự `ConsentPurposes`. */
  findPublished(): Promise<IConsentDocumentRow[]>;
  findDocument(documentId: string): Promise<IConsentDocumentRow | null>;
  listDocuments(filter: {
    purpose?: ConsentPurpose;
    status?: ConsentDocumentStatus;
  }): Promise<IConsentDocumentRow[]>;

  /** Bản nháp mới, `version` = lớn nhất của mục đích + 1. */
  createDraft(
    input: IConsentDocumentDraftInput & {
      contentHash: string;
      actorUserId: string;
    },
  ): Promise<IConsentDocumentRow>;
  /** Không còn `DRAFT` thì `ConsentDocumentNotDraftException`; không có thì `ConsentDocumentNotFoundException`. */
  updateDraft(
    documentId: string,
    input: Partial<Omit<IConsentDocumentDraftInput, 'purpose'>> & {
      contentHash: string;
    },
  ): Promise<IConsentDocumentRow>;
  /**
   * Một transaction: bản `PUBLISHED` cũ cùng mục đích → `RETIRED`, bản nháp → `PUBLISHED`,
   * ghi `admin_audit_logs`. Không phải `DRAFT` thì `ConsentDocumentNotDraftException`.
   */
  publish(
    documentId: string,
    actorUserId: string,
  ): Promise<IConsentDocumentRow>;

  /** Dòng mới nhất của từng mục đích mà người này đã có. */
  findLatestDecisions(userId: string): Promise<ILatestConsentDecision[]>;
  /**
   * Ghi một quyết định, KHOÁ dòng `users` trước khi đọc trạng thái để hai lần bấm cùng lúc
   * không cùng ghi. Không ghi (`recorded: false`) khi trạng thái không đổi: đồng ý lại cùng
   * văn bản, hoặc rút khi đang không đồng ý. Rút `LOCATION` xoá `users.default_location`
   * trong cùng transaction.
   */
  recordDecision(
    params: IRecordConsentDecisionParams,
  ): Promise<{ recorded: boolean }>;
  /** Toàn bộ sổ của một người, cũ trước. */
  listHistory(userId: string): Promise<IUserConsentHistoryItemDto[]>;
  /** Dòng mới nhất của mục đích là `GRANTED` (với mục tuỳ chọn, bản nào cũng được). */
  hasEffectiveConsent(
    userId: string,
    purpose: ConsentPurpose,
  ): Promise<boolean>;
  /**
   * Lưu vị trí mặc định CHỈ KHI đang đồng ý `LOCATION`, kiểm và ghi dưới cùng khoá dòng
   * `users` với `recordDecision` — rút đồng ý chen giữa không để sót vị trí. `false` = không
   * đồng ý, không ghi gì.
   */
  saveDefaultLocationIfConsented(
    userId: string,
    location: { lat: number; lng: number },
  ): Promise<boolean>;
}

export const IConsentRepository = Symbol('IConsentRepository');
