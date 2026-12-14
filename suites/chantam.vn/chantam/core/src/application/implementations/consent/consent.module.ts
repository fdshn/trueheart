import {
  ICreateConsentDocumentDraftUseCase,
  IGetCurrentConsentDocumentsUseCase,
  IGetMyConsentsUseCase,
  IGetUserConsentHistoryUseCase,
  IListConsentDocumentsUseCase,
  IPublishConsentDocumentUseCase,
  IRecordMyConsentUseCase,
  IUpdateConsentDocumentDraftUseCase,
} from '@/application/contracts/consent';
import { Global, Module } from '@nestjs/common';
import {
  CreateConsentDocumentDraftUseCase,
  GetCurrentConsentDocumentsUseCase,
  GetMyConsentsUseCase,
  GetUserConsentHistoryUseCase,
  ListConsentDocumentsUseCase,
  PublishConsentDocumentUseCase,
  RecordMyConsentUseCase,
  UpdateConsentDocumentDraftUseCase,
} from './consent.use-cases';

/** `@Global()` như mọi feature module của tầng application — xem `SponsorBannerUseCaseModule`. */
@Global()
@Module({
  providers: [
    GetMyConsentsUseCase,
    {
      provide: IGetCurrentConsentDocumentsUseCase,
      useClass: GetCurrentConsentDocumentsUseCase,
    },
    { provide: IGetMyConsentsUseCase, useExisting: GetMyConsentsUseCase },
    { provide: IRecordMyConsentUseCase, useClass: RecordMyConsentUseCase },
    {
      provide: IListConsentDocumentsUseCase,
      useClass: ListConsentDocumentsUseCase,
    },
    {
      provide: ICreateConsentDocumentDraftUseCase,
      useClass: CreateConsentDocumentDraftUseCase,
    },
    {
      provide: IUpdateConsentDocumentDraftUseCase,
      useClass: UpdateConsentDocumentDraftUseCase,
    },
    {
      provide: IPublishConsentDocumentUseCase,
      useClass: PublishConsentDocumentUseCase,
    },
    {
      provide: IGetUserConsentHistoryUseCase,
      useClass: GetUserConsentHistoryUseCase,
    },
  ],
  exports: [
    IGetCurrentConsentDocumentsUseCase,
    IGetMyConsentsUseCase,
    IRecordMyConsentUseCase,
    IListConsentDocumentsUseCase,
    ICreateConsentDocumentDraftUseCase,
    IUpdateConsentDocumentDraftUseCase,
    IPublishConsentDocumentUseCase,
    IGetUserConsentHistoryUseCase,
  ],
})
export class ConsentUseCaseModule {}
