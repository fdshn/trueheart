import {
  ICreateConsentDocumentDraftCommand,
  ICreateConsentDocumentDraftUseCase,
  IGetCurrentConsentDocumentsUseCase,
  IGetMyConsentsCommand,
  IGetMyConsentsUseCase,
  IGetUserConsentHistoryCommand,
  IGetUserConsentHistoryUseCase,
  IListConsentDocumentsCommand,
  IListConsentDocumentsUseCase,
  IPublishConsentDocumentCommand,
  IPublishConsentDocumentUseCase,
  IRecordMyConsentCommand,
  IRecordMyConsentUseCase,
  IUpdateConsentDocumentDraftCommand,
  IUpdateConsentDocumentDraftUseCase,
} from '@/application/contracts/consent';
import {
  ConsentDocumentNotDraftException,
  ConsentDocumentNotFoundException,
  ConsentDocumentOutdatedException,
  ConsentNotWithdrawableException,
} from '@/domain/exceptions';
import { IConfig } from '@/domain/ports/config';
import {
  IAdminConfigRepository,
  IConsentRepository,
} from '@/domain/ports/repository';
import { hashSignupFingerprint } from '@/infrastructure/security/signup-fingerprint';
import {
  IAdminConsentDocumentDto,
  IConsentDocumentDto,
  IMyConsentsDto,
  IUserConsentHistoryItemDto,
} from '@chantam.vn/chantam.core-lib/dto';
import {
  isRequiredConsentPurpose,
  summarizeConsents,
} from '@chantam.vn/chantam.core-lib/models';
import { ForbiddenException } from '@chantam/service.common-lib/exception';
import { Inject, Injectable } from '@nestjs/common';
import { computeConsentContentHash } from './consent-content-hash';

const ReadPermission = 'consent.read';
const ManagePermission = 'consent.manage';

async function assertPermission(
  admin: IAdminConfigRepository,
  actorUserId: string,
  permission: string,
): Promise<void> {
  if (!(await admin.hasPermission(actorUserId, permission)))
    throw new ForbiddenException();
}

@Injectable()
export class GetCurrentConsentDocumentsUseCase implements IGetCurrentConsentDocumentsUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
  ) {}

  public async handle(): Promise<IConsentDocumentDto[]> {
    const documents = await this.repository.findPublished();
    return documents.map((doc) => ({
      documentId: doc.documentId,
      purpose: doc.purpose,
      required: doc.required,
      version: doc.version,
      title: doc.title,
      summary: doc.summary,
      content: doc.content,
      contentHash: doc.contentHash,
      // Bản `PUBLISHED` luôn có `published_at` — CHK_consent_documents_published_at.
      publishedAt: doc.publishedAt as Date,
    }));
  }
}

@Injectable()
export class GetMyConsentsUseCase implements IGetMyConsentsUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
  ) {}

  public async handle(command: IGetMyConsentsCommand): Promise<IMyConsentsDto> {
    const [published, latest] = await Promise.all([
      this.repository.findPublished(),
      this.repository.findLatestDecisions(command.userId),
    ]);
    return summarizeConsents(published, latest);
  }
}

@Injectable()
export class RecordMyConsentUseCase implements IRecordMyConsentUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
    @Inject(IConfig)
    private readonly config: IConfig,
    private readonly getMine: GetMyConsentsUseCase,
  ) {}

  public async handle(
    command: IRecordMyConsentCommand,
  ): Promise<IMyConsentsDto> {
    const { consent } = command;
    const document = await this.repository.findDocument(consent.documentId);
    if (!document) throw new ConsentDocumentNotFoundException();

    const ipHash = hashSignupFingerprint(
      'IP',
      command.clientIp,
      this.config.security.phoneHashPepper,
    );

    if (consent.granted) {
      // Đồng ý phải trên bản đang hiệu lực — đồng ý một bản cũ là đồng ý câu chữ đã bị thay.
      if (document.status !== 'PUBLISHED')
        throw new ConsentDocumentOutdatedException();
      await this.repository.recordDecision({
        userId: command.userId,
        documentId: document.documentId,
        decision: 'GRANTED',
        source: 'IN_APP',
        ipHash,
        deviceHash: null,
      });
    } else {
      if (isRequiredConsentPurpose(document.purpose))
        throw new ConsentNotWithdrawableException();
      // Rút là rút CÁI ĐÃ ĐỒNG Ý: trỏ văn bản của lần đồng ý gần nhất, không phải bản client
      // đang xem. Chưa từng đồng ý thì không có gì để rút.
      const latest = (
        await this.repository.findLatestDecisions(command.userId)
      ).find((row) => row.purpose === document.purpose);
      if (latest?.decision === 'GRANTED')
        await this.repository.recordDecision({
          userId: command.userId,
          documentId: latest.documentId,
          decision: 'WITHDRAWN',
          source: 'IN_APP',
          ipHash,
          deviceHash: null,
        });
    }

    return this.getMine.handle({ userId: command.userId });
  }
}

@Injectable()
export class ListConsentDocumentsUseCase implements IListConsentDocumentsUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IListConsentDocumentsCommand,
  ): Promise<IAdminConsentDocumentDto[]> {
    await assertPermission(this.admin, command.actorUserId, ReadPermission);
    return this.repository.listDocuments({
      purpose: command.purpose,
      status: command.status,
    });
  }
}

@Injectable()
export class CreateConsentDocumentDraftUseCase implements ICreateConsentDocumentDraftUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: ICreateConsentDocumentDraftCommand,
  ): Promise<IAdminConsentDocumentDto> {
    await assertPermission(this.admin, command.actorUserId, ManagePermission);
    const { document } = command;
    return this.repository.createDraft({
      purpose: document.purpose,
      title: document.title,
      summary: document.summary,
      content: document.content,
      contentHash: computeConsentContentHash(document),
      actorUserId: command.actorUserId,
    });
  }
}

@Injectable()
export class UpdateConsentDocumentDraftUseCase implements IUpdateConsentDocumentDraftUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IUpdateConsentDocumentDraftCommand,
  ): Promise<IAdminConsentDocumentDto> {
    await assertPermission(this.admin, command.actorUserId, ManagePermission);
    const current = await this.repository.findDocument(command.documentId);
    if (!current) throw new ConsentDocumentNotFoundException();
    if (current.status !== 'DRAFT')
      throw new ConsentDocumentNotDraftException();

    const next = {
      title: command.document.title ?? current.title,
      summary: command.document.summary ?? current.summary,
      content: command.document.content ?? current.content,
    };
    return this.repository.updateDraft(command.documentId, {
      ...next,
      contentHash: computeConsentContentHash(next),
    });
  }
}

@Injectable()
export class PublishConsentDocumentUseCase implements IPublishConsentDocumentUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IPublishConsentDocumentCommand,
  ): Promise<IAdminConsentDocumentDto> {
    await assertPermission(this.admin, command.actorUserId, ManagePermission);
    return this.repository.publish(command.documentId, command.actorUserId);
  }
}

@Injectable()
export class GetUserConsentHistoryUseCase implements IGetUserConsentHistoryUseCase {
  public constructor(
    @Inject(IConsentRepository)
    private readonly repository: IConsentRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IGetUserConsentHistoryCommand,
  ): Promise<IUserConsentHistoryItemDto[]> {
    await assertPermission(this.admin, command.actorUserId, ReadPermission);
    return this.repository.listHistory(command.userId);
  }
}
