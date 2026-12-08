import {
  ConsentDocumentNotDraftException,
  ConsentDocumentNotFoundException,
  ConsentDocumentOutdatedException,
} from '@/domain/exceptions';
import {
  IConsentDocumentRow,
  IConsentRepository,
  IRecordConsentDecisionParams,
} from '@/domain/ports/repository';
import {
  IConsentDocumentDraftInput,
  IUserConsentHistoryItemDto,
} from '@chantam.vn/chantam.core-lib/dto';
import {
  ConsentDecision,
  ConsentDocumentStatus,
  ConsentPurpose,
  ConsentPurposes,
  ConsentSource,
  ILatestConsentDecision,
  isRequiredConsentPurpose,
} from '@chantam.vn/chantam.core-lib/models';
import { Injectable } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { latestConsentGrantedSql } from './sql/consent-sql';
import { updateReturning } from './update-returning';

interface IDocumentRow {
  global_id: string;
  purpose: ConsentPurpose;
  version: number;
  title: string;
  summary: string;
  content: string;
  content_hash: string;
  status: ConsentDocumentStatus;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const DocumentColumns = `global_id, purpose, version, title, summary, content, content_hash,
  status, published_at, created_at, updated_at`;

function toDocument(row: IDocumentRow): IConsentDocumentRow {
  return {
    documentId: row.global_id,
    purpose: row.purpose,
    required: isRequiredConsentPurpose(row.purpose),
    version: Number(row.version),
    title: row.title,
    summary: row.summary,
    content: row.content,
    contentHash: row.content_hash,
    status: row.status,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function byPurposeOrder<T extends { purpose: ConsentPurpose }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      ConsentPurposes.indexOf(a.purpose) - ConsentPurposes.indexOf(b.purpose),
  );
}

@Injectable()
export class ConsentRepository implements IConsentRepository {
  public constructor(
    @InjectEntityManager() private readonly manager: EntityManager,
  ) {}

  public async findPublished(): Promise<IConsentDocumentRow[]> {
    const rows = await this.manager.query<IDocumentRow[]>(
      `SELECT ${DocumentColumns} FROM consent_documents WHERE status = 'PUBLISHED'`,
    );
    return byPurposeOrder(rows.map(toDocument));
  }

  public async findDocument(
    documentId: string,
  ): Promise<IConsentDocumentRow | null> {
    const [row] = await this.manager.query<IDocumentRow[]>(
      `SELECT ${DocumentColumns} FROM consent_documents WHERE global_id = $1`,
      [documentId],
    );
    return row ? toDocument(row) : null;
  }

  public async listDocuments(filter: {
    purpose?: ConsentPurpose;
    status?: ConsentDocumentStatus;
  }): Promise<IConsentDocumentRow[]> {
    const rows = await this.manager.query<IDocumentRow[]>(
      `SELECT ${DocumentColumns} FROM consent_documents
        WHERE ($1::text IS NULL OR purpose = $1)
          AND ($2::text IS NULL OR status = $2)
        ORDER BY purpose, version DESC`,
      [filter.purpose ?? null, filter.status ?? null],
    );
    return rows.map(toDocument);
  }

  public async createDraft(
    input: IConsentDocumentDraftInput & {
      contentHash: string;
      actorUserId: string;
    },
  ): Promise<IConsentDocumentRow> {
    // Hai Admin tạo nháp cùng lúc thì một người đụng `UQ_consent_documents_purpose_version`
    // và nhận lỗi — chấp nhận được với một bảng vài chục dòng do một nhóm nhỏ soạn.
    const [row] = await this.manager.query<IDocumentRow[]>(
      `INSERT INTO consent_documents
         (purpose, version, title, summary, content, content_hash, status, created_by)
       SELECT $1, COALESCE(MAX(version), 0) + 1, $2, $3, $4, $5, 'DRAFT', $6
         FROM consent_documents WHERE purpose = $1
       RETURNING ${DocumentColumns}`,
      [
        input.purpose,
        input.title,
        input.summary,
        input.content,
        input.contentHash,
        input.actorUserId,
      ],
    );
    return toDocument(row);
  }

  public async updateDraft(
    documentId: string,
    input: Partial<Omit<IConsentDocumentDraftInput, 'purpose'>> & {
      contentHash: string;
    },
  ): Promise<IConsentDocumentRow> {
    const [row] = await updateReturning<IDocumentRow>(
      this.manager,
      `UPDATE consent_documents
          SET title = COALESCE($2, title),
              summary = COALESCE($3, summary),
              content = COALESCE($4, content),
              content_hash = $5,
              updated_at = now()
        WHERE global_id = $1 AND status = 'DRAFT'
        RETURNING ${DocumentColumns}`,
      [
        documentId,
        input.title ?? null,
        input.summary ?? null,
        input.content ?? null,
        input.contentHash,
      ],
    );
    if (row) return toDocument(row);
    if (await this.findDocument(documentId))
      throw new ConsentDocumentNotDraftException();
    throw new ConsentDocumentNotFoundException();
  }

  public async publish(
    documentId: string,
    actorUserId: string,
  ): Promise<IConsentDocumentRow> {
    return this.manager.transaction(async (manager) => {
      const [target] = await manager.query<{ purpose: ConsentPurpose }[]>(
        `SELECT purpose FROM consent_documents WHERE global_id = $1`,
        [documentId],
      );
      if (!target) throw new ConsentDocumentNotFoundException();
      // Hai lần công bố CÙNG mục đích xếp hàng ở đây (khoá theo mục đích, nhả khi transaction
      // kết thúc). Không có nó, lần sau đụng index "một bản PUBLISHED" và ra 500.
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtext('consent_documents:' || $1))`,
        [target.purpose],
      );
      const [draft] = await manager.query<IDocumentRow[]>(
        `SELECT ${DocumentColumns} FROM consent_documents
          WHERE global_id = $1 FOR UPDATE`,
        [documentId],
      );
      if (draft.status !== 'DRAFT')
        throw new ConsentDocumentNotDraftException();
      // Bản nháp cũ hơn bản đã từng công bố không được đè văn bản pháp lý mới hơn.
      const [newest] = await manager.query<{ version: number | null }[]>(
        `SELECT max(version) AS version FROM consent_documents
          WHERE purpose = $1 AND status <> 'DRAFT'`,
        [draft.purpose],
      );
      if (newest?.version != null && Number(newest.version) > draft.version)
        throw new ConsentDocumentOutdatedException();

      const retired = await updateReturning<{ global_id: string }>(
        manager,
        `UPDATE consent_documents SET status = 'RETIRED', updated_at = now()
          WHERE purpose = $1 AND status = 'PUBLISHED'
          RETURNING global_id`,
        [draft.purpose],
      );
      const [row] = await updateReturning<IDocumentRow>(
        manager,
        `UPDATE consent_documents
            SET status = 'PUBLISHED', published_at = now(), published_by = $2,
                updated_at = now()
          WHERE global_id = $1
          RETURNING ${DocumentColumns}`,
        [documentId, actorUserId],
      );
      await manager.query(
        `INSERT INTO admin_audit_logs
          (actor_user_id, action, resource_type, resource_id, before_json, after_json)
         VALUES ($1, 'consent_document.publish', 'consent_document', $2, $3::jsonb, $4::jsonb)`,
        [
          actorUserId,
          documentId,
          JSON.stringify({ retired: retired.map((doc) => doc.global_id) }),
          JSON.stringify({
            purpose: row.purpose,
            version: row.version,
            contentHash: row.content_hash,
          }),
        ],
      );
      return toDocument(row);
    });
  }

  public async findLatestDecisions(
    userId: string,
  ): Promise<ILatestConsentDecision[]> {
    const rows = await this.manager.query<
      {
        purpose: ConsentPurpose;
        document_id: string;
        version: number;
        decision: ConsentDecision;
        source: ConsentSource;
        created_at: Date;
      }[]
    >(
      `SELECT DISTINCT ON (uc.purpose)
              uc.purpose, uc.document_id, doc.version, uc.decision, uc.source, uc.created_at
         FROM user_consents uc
         JOIN consent_documents doc ON doc.global_id = uc.document_id
        WHERE uc.user_id = $1
        ORDER BY uc.purpose, uc.id DESC`,
      [userId],
    );
    return byPurposeOrder(
      rows.map((row) => ({
        purpose: row.purpose,
        documentId: row.document_id,
        version: Number(row.version),
        decision: row.decision,
        source: row.source,
        decidedAt: row.created_at,
      })),
    );
  }

  public async recordDecision(
    params: IRecordConsentDecisionParams,
  ): Promise<{ recorded: boolean }> {
    return this.manager.transaction(async (manager) => {
      // Khoá theo NGƯỜI: hai lần bấm cùng lúc xếp hàng ở đây, lần sau đọc thấy dòng lần
      // trước vừa ghi và trả `recorded: false` thay vì ghi trùng.
      await manager.query(
        `SELECT 1 FROM users WHERE global_id = $1 FOR UPDATE`,
        [params.userId],
      );
      const [document] = await manager.query<{ purpose: ConsentPurpose }[]>(
        `SELECT purpose FROM consent_documents WHERE global_id = $1`,
        [params.documentId],
      );
      if (!document) throw new ConsentDocumentNotFoundException();

      const [latest] = await manager.query<
        {
          decision: ConsentDecision;
          document_id: string;
          source: ConsentSource;
        }[]
      >(
        `SELECT decision, document_id, source FROM user_consents
          WHERE user_id = $1 AND purpose = $2
          ORDER BY id DESC LIMIT 1`,
        [params.userId, document.purpose],
      );
      // Đồng ý do migration ghi thay người dùng KHÔNG phải một lần bấm thật: người dùng tự
      // bấm đồng ý trên đúng văn bản đó vẫn là thay đổi — nó biến giả định thành bằng chứng.
      const unchanged =
        params.decision === 'WITHDRAWN'
          ? !latest || latest.decision === 'WITHDRAWN'
          : latest?.decision === 'GRANTED' &&
            latest.document_id === params.documentId &&
            (latest.source !== 'ADMIN_MIGRATION' ||
              params.source === 'ADMIN_MIGRATION');
      if (unchanged) return { recorded: false };

      // Rút là rút CÁI ĐÃ ĐỒNG Ý: dòng rút trỏ văn bản của dòng đồng ý đọc dưới khoá, không
      // trỏ văn bản client gửi (có thể đã cũ, hoặc là bản nháp/bản mới chưa từng đồng ý).
      const documentId =
        params.decision === 'WITHDRAWN' && latest
          ? latest.document_id
          : params.documentId;
      await manager.query(
        `INSERT INTO user_consents
           (user_id, document_id, purpose, decision, source, ip_hash, device_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          params.userId,
          documentId,
          document.purpose,
          params.decision,
          params.source,
          params.ipHash,
          params.deviceHash,
        ],
      );
      // Rút đồng ý vị trí = không còn căn cứ giữ vị trí. Xoá cùng transaction để không có
      // khoảnh khắc nào vị trí còn nằm đó mà sổ đã ghi "rút".
      if (params.decision === 'WITHDRAWN' && document.purpose === 'LOCATION')
        await manager.query(
          `UPDATE users SET default_location = NULL WHERE global_id = $1`,
          [params.userId],
        );
      return { recorded: true };
    });
  }

  public async listHistory(
    userId: string,
  ): Promise<IUserConsentHistoryItemDto[]> {
    const rows = await this.manager.query<
      {
        id: string;
        purpose: ConsentPurpose;
        document_id: string;
        version: number;
        content_hash: string;
        decision: ConsentDecision;
        source: ConsentSource;
        has_ip_hash: boolean;
        has_device_hash: boolean;
        created_at: Date;
      }[]
    >(
      `SELECT uc.id::text AS id, uc.purpose, uc.document_id, doc.version, doc.content_hash,
              uc.decision, uc.source,
              uc.ip_hash IS NOT NULL AS has_ip_hash,
              uc.device_hash IS NOT NULL AS has_device_hash,
              uc.created_at
         FROM user_consents uc
         JOIN consent_documents doc ON doc.global_id = uc.document_id
        WHERE uc.user_id = $1
        ORDER BY uc.id ASC`,
      [userId],
    );
    return rows.map((row) => ({
      id: row.id,
      purpose: row.purpose,
      documentId: row.document_id,
      version: Number(row.version),
      contentHash: row.content_hash,
      decision: row.decision,
      source: row.source,
      hasIpHash: row.has_ip_hash,
      hasDeviceHash: row.has_device_hash,
      createdAt: row.created_at,
    }));
  }

  public async hasEffectiveConsent(
    userId: string,
    purpose: ConsentPurpose,
  ): Promise<boolean> {
    const [row] = await this.manager.query<{ ok: boolean | null }[]>(
      `SELECT ${latestConsentGrantedSql('$1::uuid', purpose)} AS ok`,
      [userId],
    );
    return row?.ok === true;
  }

  public async saveDefaultLocationIfConsented(
    userId: string,
    location: { lat: number; lng: number },
  ): Promise<boolean> {
    return this.manager.transaction(async (manager) => {
      // Cùng khoá với `recordDecision`: lần rút chen vào phải chờ lần ghi này xong (rồi xoá
      // vị trí), hoặc lần ghi này chờ lần rút xong (rồi thấy WITHDRAWN và không ghi).
      await manager.query(
        `SELECT 1 FROM users WHERE global_id = $1 FOR UPDATE`,
        [userId],
      );
      const saved = await updateReturning<{ global_id: string }>(
        manager,
        `UPDATE users
            SET default_location =
                  ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography
          WHERE global_id = $1 AND ${latestConsentGrantedSql('$1::uuid', 'LOCATION')}
          RETURNING global_id`,
        [userId, location.lng, location.lat],
      );
      return saved.length > 0;
    });
  }
}
