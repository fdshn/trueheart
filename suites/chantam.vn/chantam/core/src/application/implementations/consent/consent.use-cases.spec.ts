import {
  ConsentDocumentNotFoundException,
  ConsentDocumentOutdatedException,
  ConsentNotWithdrawableException,
} from '@/domain/exceptions';
import { IConsentDocumentRow } from '@/domain/ports/repository';
import { ILatestConsentDecision } from '@chantam.vn/chantam.core-lib/models';
import { ForbiddenException } from '@chantam/service.common-lib/exception';
import { createHash, createHmac } from 'node:crypto';
import { computeConsentContentHash } from './consent-content-hash';
import {
  CreateConsentDocumentDraftUseCase,
  GetMyConsentsUseCase,
  RecordMyConsentUseCase,
} from './consent.use-cases';

const Pepper = 'pepper';
const UserId = 'user-1';
const ClientIp = '203.0.113.9';

function doc(
  id: string,
  purpose: IConsentDocumentRow['purpose'],
  status: IConsentDocumentRow['status'] = 'PUBLISHED',
  version = 1,
): IConsentDocumentRow {
  return {
    documentId: id,
    purpose,
    required: purpose === 'TERMS_AND_PRIVACY',
    version,
    title: 't',
    summary: 's',
    content: 'c',
    contentHash: 'h',
    status,
    publishedAt: status === 'DRAFT' ? null : new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const Published = [
  doc('t1', 'TERMS_AND_PRIVACY'),
  doc('l1', 'LOCATION'),
  doc('p1', 'PROMOTIONAL_NOTIFICATIONS'),
];

function build(options: {
  documents?: IConsentDocumentRow[];
  latest?: ILatestConsentDecision[];
  isAdmin?: boolean;
}) {
  const documents = options.documents ?? Published;
  const repository = {
    findPublished: jest.fn(async () =>
      documents.filter((row) => row.status === 'PUBLISHED'),
    ),
    findDocument: jest.fn(
      async (id: string) =>
        documents.find((row) => row.documentId === id) ?? null,
    ),
    findLatestDecisions: jest.fn(async () => options.latest ?? []),
    recordDecision: jest.fn(async () => ({ recorded: true })),
    createDraft: jest.fn(async (input: { purpose: string }) =>
      doc('d1', input.purpose as never, 'DRAFT', 2),
    ),
  };
  const admin = {
    hasPermission: jest.fn(async () => options.isAdmin ?? true),
  };
  const config = { security: { phoneHashPepper: Pepper } };
  const getMine = new GetMyConsentsUseCase(repository as never);
  return {
    repository,
    admin,
    record: new RecordMyConsentUseCase(
      repository as never,
      config as never,
      getMine,
    ),
    createDraft: new CreateConsentDocumentDraftUseCase(
      repository as never,
      admin as never,
    ),
  };
}

function granted(
  purpose: ILatestConsentDecision['purpose'],
  documentId: string,
): ILatestConsentDecision {
  return {
    purpose,
    documentId,
    version: 1,
    decision: 'GRANTED',
    source: 'IN_APP',
    decidedAt: new Date(),
  };
}

describe('RecordMyConsentUseCase', () => {
  it('không cho rút điều khoản bắt buộc', async () => {
    const { record, repository } = build({
      latest: [granted('TERMS_AND_PRIVACY', 't1')],
    });

    await expect(
      record.handle({
        userId: UserId,
        clientIp: ClientIp,
        consent: { documentId: 't1', granted: false },
      }),
    ).rejects.toBeInstanceOf(ConsentNotWithdrawableException);
    expect(repository.recordDecision).not.toHaveBeenCalled();
  });

  it('đồng ý một bản đã có phiên bản mới thì báo outdated', async () => {
    const { record, repository } = build({
      documents: [...Published, doc('l0', 'LOCATION', 'RETIRED')],
    });

    await expect(
      record.handle({
        userId: UserId,
        clientIp: ClientIp,
        consent: { documentId: 'l0', granted: true },
      }),
    ).rejects.toBeInstanceOf(ConsentDocumentOutdatedException);
    expect(repository.recordDecision).not.toHaveBeenCalled();
  });

  it('văn bản không tồn tại thì 404', async () => {
    const { record } = build({});

    await expect(
      record.handle({
        userId: UserId,
        clientIp: ClientIp,
        consent: { documentId: 'nope', granted: true },
      }),
    ).rejects.toBeInstanceOf(ConsentDocumentNotFoundException);
  });

  it('rút LOCATION ghi WITHDRAWN trỏ đúng văn bản của lần đồng ý gần nhất', async () => {
    const { record, repository } = build({
      documents: [
        ...Published.slice(0, 1),
        doc('l2', 'LOCATION', 'PUBLISHED', 2),
        doc('l1', 'LOCATION', 'RETIRED'),
        Published[2],
      ],
      latest: [granted('LOCATION', 'l1')],
    });

    await record.handle({
      userId: UserId,
      clientIp: ClientIp,
      consent: { documentId: 'l2', granted: false },
    });

    expect(repository.recordDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: UserId,
        documentId: 'l1',
        decision: 'WITHDRAWN',
        source: 'IN_APP',
      }),
    );
  });

  it('rút mục chưa từng đồng ý thì không ghi gì', async () => {
    const { record, repository } = build({});

    const result = await record.handle({
      userId: UserId,
      clientIp: ClientIp,
      consent: { documentId: 'p1', granted: false },
    });

    expect(repository.recordDecision).not.toHaveBeenCalled();
    expect(
      result.items.find((item) => item.purpose === 'PROMOTIONAL_NOTIFICATIONS')
        ?.granted,
    ).toBe(false);
  });

  it('đồng ý ghi GRANTED nguồn IN_APP với IP đã băm, không lưu IP thô', async () => {
    const { record, repository } = build({});

    await record.handle({
      userId: UserId,
      clientIp: ClientIp,
      consent: { documentId: 'p1', granted: true },
    });

    expect(repository.recordDecision).toHaveBeenCalledWith({
      userId: UserId,
      documentId: 'p1',
      decision: 'GRANTED',
      source: 'IN_APP',
      ipHash: createHmac('sha256', Pepper)
        .update(`IP:${ClientIp}`)
        .digest('hex'),
      deviceHash: null,
    });
  });
});

describe('CreateConsentDocumentDraftUseCase', () => {
  it('tự tính contentHash, không nhận từ client', async () => {
    const { createDraft, repository } = build({});

    await createDraft.handle({
      actorUserId: 'admin-1',
      document: {
        purpose: 'LOCATION',
        title: 'Tiêu đề',
        summary: 'Tóm tắt',
        content: 'Nội dung',
      },
    });

    expect(repository.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: 'LOCATION',
        contentHash: createHash('sha256')
          .update('Tiêu đề\nTóm tắt\nNội dung', 'utf8')
          .digest('hex'),
        actorUserId: 'admin-1',
      }),
    );
  });

  it('thiếu quyền consent.manage thì 403', async () => {
    const { createDraft, repository } = build({ isAdmin: false });

    await expect(
      createDraft.handle({
        actorUserId: 'admin-1',
        document: {
          purpose: 'LOCATION',
          title: 't',
          summary: 's',
          content: 'c',
        },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.createDraft).not.toHaveBeenCalled();
  });
});

describe('computeConsentContentHash', () => {
  it('sha256 hex của title \\n summary \\n content', () => {
    expect(
      computeConsentContentHash({ title: 'a', summary: 'b', content: 'c' }),
    ).toBe(createHash('sha256').update('a\nb\nc', 'utf8').digest('hex'));
  });
});
