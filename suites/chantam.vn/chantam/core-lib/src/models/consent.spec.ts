import {
  ConsentPurposes,
  ICurrentConsentDocumentRef,
  ILatestConsentDecision,
  summarizeConsents,
} from './consent';

const DecidedAt = new Date('2026-12-08T00:00:00Z');

const V1: ICurrentConsentDocumentRef[] = [
  { purpose: 'TERMS_AND_PRIVACY', documentId: 't1', version: 1 },
  { purpose: 'LOCATION', documentId: 'l1', version: 1 },
  { purpose: 'PROMOTIONAL_NOTIFICATIONS', documentId: 'p1', version: 1 },
];

function decision(
  partial: Partial<ILatestConsentDecision> &
    Pick<ILatestConsentDecision, 'purpose' | 'documentId'>,
): ILatestConsentDecision {
  return {
    version: 1,
    decision: 'GRANTED',
    source: 'IN_APP',
    decidedAt: DecidedAt,
    ...partial,
  };
}

function item(summary: ReturnType<typeof summarizeConsents>, purpose: string) {
  const found = summary.items.find((entry) => entry.purpose === purpose);
  if (!found) throw new Error(`thiếu ${purpose}`);
  return found;
}

describe('summarizeConsents', () => {
  it('chưa có dòng nào: điều khoản bắt buộc đang chờ, không mục nào được đồng ý', () => {
    const summary = summarizeConsents(V1, []);

    expect(summary.pending).toEqual(['TERMS_AND_PRIVACY']);
    expect(summary.notices).toEqual([]);
    expect(summary.items.map((entry) => entry.granted)).toEqual([
      false,
      false,
      false,
    ]);
    expect(item(summary, 'LOCATION').documentId).toBeNull();
    expect(item(summary, 'LOCATION').decidedAt).toBeNull();
  });

  it('đồng ý điều khoản bản hiện hành: hết chờ', () => {
    const summary = summarizeConsents(V1, [
      decision({ purpose: 'TERMS_AND_PRIVACY', documentId: 't1' }),
    ]);

    expect(summary.pending).toEqual([]);
    expect(item(summary, 'TERMS_AND_PRIVACY')).toMatchObject({
      granted: true,
      documentId: 't1',
      version: 1,
      decidedAt: DecidedAt,
      hasNewerVersion: false,
    });
  });

  it('điều khoản có bản mới: đồng ý bản cũ không còn đủ', () => {
    const current = [
      { purpose: 'TERMS_AND_PRIVACY' as const, documentId: 't2', version: 2 },
      ...V1.slice(1),
    ];
    const summary = summarizeConsents(current, [
      decision({ purpose: 'TERMS_AND_PRIVACY', documentId: 't1' }),
    ]);

    expect(summary.pending).toEqual(['TERMS_AND_PRIVACY']);
    expect(item(summary, 'TERMS_AND_PRIVACY')).toMatchObject({
      granted: false,
      documentId: 't1',
      hasNewerVersion: true,
    });
  });

  it('mục tuỳ chọn có bản mới: đồng ý cũ vẫn hiệu lực nhưng báo có bản mới', () => {
    const current = [
      V1[0],
      { purpose: 'LOCATION' as const, documentId: 'l2', version: 2 },
      V1[2],
    ];
    const summary = summarizeConsents(current, [
      decision({ purpose: 'LOCATION', documentId: 'l1' }),
    ]);

    expect(item(summary, 'LOCATION')).toMatchObject({
      granted: true,
      hasNewerVersion: true,
    });
  });

  it('vị trí được ghi nhận tự động thì báo LOCATION_ASSUMED', () => {
    const summary = summarizeConsents(V1, [
      decision({
        purpose: 'LOCATION',
        documentId: 'l1',
        source: 'ADMIN_MIGRATION',
      }),
    ]);

    expect(summary.notices).toEqual(['LOCATION_ASSUMED']);
  });

  it('người dùng tự quyết vị trí thì hết notice — cả đồng ý lẫn rút', () => {
    for (const choice of ['GRANTED', 'WITHDRAWN'] as const) {
      const summary = summarizeConsents(V1, [
        decision({
          purpose: 'LOCATION',
          documentId: 'l1',
          decision: choice,
          source: 'IN_APP',
        }),
      ]);
      expect(summary.notices).toEqual([]);
    }
  });

  it('đã rút thì không còn đồng ý', () => {
    const summary = summarizeConsents(V1, [
      decision({
        purpose: 'PROMOTIONAL_NOTIFICATIONS',
        documentId: 'p1',
        decision: 'WITHDRAWN',
      }),
    ]);

    expect(item(summary, 'PROMOTIONAL_NOTIFICATIONS').granted).toBe(false);
  });

  it('danh sách luôn theo thứ tự ConsentPurposes và đánh dấu đúng mục bắt buộc', () => {
    const summary = summarizeConsents([...V1].reverse(), []);

    expect(summary.items.map((entry) => entry.purpose)).toEqual([
      ...ConsentPurposes,
    ]);
    expect(summary.items.map((entry) => entry.required)).toEqual([
      true,
      false,
      false,
    ]);
  });
});
