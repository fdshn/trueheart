import type {
  IAdminConsentDocumentDto,
  IConsentDocumentDto,
  ICreateConsentDocumentBodyDto,
  IMyConsentsDto,
  IRecordConsentBodyDto,
  IUpdateConsentDocumentBodyDto,
  IUserConsentHistoryItemDto,
} from '@chantam.vn/chantam.core-lib/dto';
import type {
  ConsentDocumentStatus,
  ConsentPurpose,
} from '@chantam.vn/chantam.core-lib/models';
import { IUseCase } from '@chantam/service.common-lib';

/** Công khai — không cần đăng nhập. */
export type IGetCurrentConsentDocumentsCommand = Record<string, never>;
export interface IGetCurrentConsentDocumentsUseCase extends IUseCase<
  IGetCurrentConsentDocumentsCommand,
  IConsentDocumentDto[]
> {}
export const IGetCurrentConsentDocumentsUseCase = Symbol(
  'IGetCurrentConsentDocumentsUseCase',
);

export interface IGetMyConsentsCommand {
  readonly userId: string;
}
export interface IGetMyConsentsUseCase extends IUseCase<
  IGetMyConsentsCommand,
  IMyConsentsDto
> {}
export const IGetMyConsentsUseCase = Symbol('IGetMyConsentsUseCase');

export interface IRecordMyConsentCommand extends IRecordConsentBodyDto {
  readonly userId: string;
  /** Lấy từ request ở controller, không bao giờ từ body. */
  readonly clientIp: string;
}
export interface IRecordMyConsentUseCase extends IUseCase<
  IRecordMyConsentCommand,
  IMyConsentsDto
> {}
export const IRecordMyConsentUseCase = Symbol('IRecordMyConsentUseCase');

export interface IListConsentDocumentsCommand {
  readonly actorUserId: string;
  readonly purpose?: ConsentPurpose;
  readonly status?: ConsentDocumentStatus;
}
export interface IListConsentDocumentsUseCase extends IUseCase<
  IListConsentDocumentsCommand,
  IAdminConsentDocumentDto[]
> {}
export const IListConsentDocumentsUseCase = Symbol(
  'IListConsentDocumentsUseCase',
);

export interface ICreateConsentDocumentDraftCommand extends ICreateConsentDocumentBodyDto {
  readonly actorUserId: string;
}
export interface ICreateConsentDocumentDraftUseCase extends IUseCase<
  ICreateConsentDocumentDraftCommand,
  IAdminConsentDocumentDto
> {}
export const ICreateConsentDocumentDraftUseCase = Symbol(
  'ICreateConsentDocumentDraftUseCase',
);

export interface IUpdateConsentDocumentDraftCommand extends IUpdateConsentDocumentBodyDto {
  readonly actorUserId: string;
  readonly documentId: string;
}
export interface IUpdateConsentDocumentDraftUseCase extends IUseCase<
  IUpdateConsentDocumentDraftCommand,
  IAdminConsentDocumentDto
> {}
export const IUpdateConsentDocumentDraftUseCase = Symbol(
  'IUpdateConsentDocumentDraftUseCase',
);

export interface IPublishConsentDocumentCommand {
  readonly actorUserId: string;
  readonly documentId: string;
}
export interface IPublishConsentDocumentUseCase extends IUseCase<
  IPublishConsentDocumentCommand,
  IAdminConsentDocumentDto
> {}
export const IPublishConsentDocumentUseCase = Symbol(
  'IPublishConsentDocumentUseCase',
);

export interface IGetUserConsentHistoryCommand {
  readonly actorUserId: string;
  readonly userId: string;
}
export interface IGetUserConsentHistoryUseCase extends IUseCase<
  IGetUserConsentHistoryCommand,
  IUserConsentHistoryItemDto[]
> {}
export const IGetUserConsentHistoryUseCase = Symbol(
  'IGetUserConsentHistoryUseCase',
);
