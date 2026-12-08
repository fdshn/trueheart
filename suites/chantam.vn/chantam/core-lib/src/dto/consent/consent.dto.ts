import type {
  ConsentDecision,
  ConsentDocumentStatus,
  ConsentNotice,
  ConsentPurpose,
  ConsentSource,
} from '../../models/consent';

/** Văn bản đang công bố của một mục đích — app hiện nó cạnh ô đồng ý. */
export interface IConsentDocumentDto {
  documentId: string;
  purpose: ConsentPurpose;
  required: boolean;
  version: number;
  title: string;
  /** Đoạn ngắn hiện cạnh checkbox. */
  summary: string;
  /** Toàn văn, Markdown. */
  content: string;
  /** sha256 hex của `title + "\n" + summary + "\n" + content`. */
  contentHash: string;
  publishedAt: Date;
}

/** Một lựa chọn của người dùng trên đúng một phiên bản văn bản. */
export interface IConsentChoiceDto {
  documentId: string;
  granted: boolean;
}

export interface IMyConsentItemDto {
  purpose: ConsentPurpose;
  required: boolean;
  /** Đang có hiệu lực hay không. */
  granted: boolean;
  /** Văn bản của quyết định gần nhất; `null` khi chưa từng quyết. */
  documentId: string | null;
  version: number | null;
  decidedAt: Date | null;
  /** Đã có phiên bản mới hơn bản người dùng quyết gần nhất. */
  hasNewerVersion: boolean;
}

export interface IMyConsentsDto {
  /** Đủ mọi mục đích, theo thứ tự `ConsentPurposes`. */
  items: IMyConsentItemDto[];
  /** Mục bắt buộc chưa đồng ý bản hiện hành — khác rỗng thì app chặn bằng popup. */
  pending: ConsentPurpose[];
  notices: ConsentNotice[];
}

export interface IRecordConsentBodyDto {
  consent: IConsentChoiceDto;
}

export interface IAdminConsentDocumentDto extends Omit<
  IConsentDocumentDto,
  'publishedAt'
> {
  status: ConsentDocumentStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IConsentDocumentDraftInput {
  purpose: ConsentPurpose;
  title: string;
  summary: string;
  content: string;
}

export interface ICreateConsentDocumentBodyDto {
  document: IConsentDocumentDraftInput;
}

export interface IUpdateConsentDocumentBodyDto {
  document: Partial<Omit<IConsentDocumentDraftInput, 'purpose'>>;
}

/** Một dòng trong sổ đồng ý — Admin tra cứu, không lộ băm IP/thiết bị. */
export interface IUserConsentHistoryItemDto {
  id: string;
  purpose: ConsentPurpose;
  documentId: string;
  version: number;
  contentHash: string;
  decision: ConsentDecision;
  source: ConsentSource;
  hasIpHash: boolean;
  hasDeviceHash: boolean;
  createdAt: Date;
}
