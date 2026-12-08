import {
  IAdminConsentDocumentDto,
  IConsentChoiceDto,
  IConsentDocumentDraftInput,
  IConsentDocumentDto,
  ICreateConsentDocumentBodyDto,
  IMyConsentItemDto,
  IMyConsentsDto,
  IRecordConsentBodyDto,
  IUpdateConsentDocumentBodyDto,
  IUserConsentHistoryItemDto,
} from '@chantam.vn/chantam.core-lib/dto';
import {
  ConsentDecision,
  ConsentDecisions,
  ConsentDocumentStatus,
  ConsentDocumentStatuses,
  ConsentNotice,
  ConsentNotices,
  ConsentPurpose,
  ConsentPurposes,
  ConsentSource,
  ConsentSources,
} from '@chantam.vn/chantam.core-lib/models';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';

export class ConsentChoiceDto implements IConsentChoiceDto {
  @ApiProperty({
    format: 'uuid',
    description:
      '`documentId` của văn bản đang công bố, lấy từ `GET /consent-documents/current`.',
  })
  @IsUUID()
  documentId: string;

  @ApiProperty({
    description:
      '`true` = đồng ý. Mục tuỳ chọn không gửi hoặc `false` đều là KHÔNG đồng ý.',
  })
  @IsBoolean()
  granted: boolean;
}

export class ConsentDocumentDto implements IConsentDocumentDto {
  @ApiProperty({ format: 'uuid' }) documentId: string;
  @ApiProperty({ enum: ConsentPurposes }) purpose: ConsentPurpose;
  @ApiProperty({
    description: '`true` = không đồng ý thì không dùng được app.',
  })
  required: boolean;
  @ApiProperty() version: number;
  @ApiProperty() title: string;
  @ApiProperty({ description: 'Đoạn ngắn hiện cạnh ô đồng ý.' })
  summary: string;
  @ApiProperty({ description: 'Toàn văn, Markdown.' }) content: string;
  @ApiProperty({
    description: 'sha256 hex của `title + "\\n" + summary + "\\n" + content`.',
  })
  contentHash: string;
  @ApiProperty() publishedAt: Date;
}

export class CurrentConsentDocumentsDto {
  @ApiProperty({
    type: () => [ConsentDocumentDto],
    description:
      'Theo thứ tự cố định; mục bắt buộc `TERMS_AND_PRIVACY` luôn đứng đầu.',
  })
  documents: ConsentDocumentDto[];
}

export class MyConsentItemDto implements IMyConsentItemDto {
  @ApiProperty({ enum: ConsentPurposes }) purpose: ConsentPurpose;
  @ApiProperty() required: boolean;
  @ApiProperty({ description: 'Đồng ý đang có hiệu lực.' }) granted: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  documentId: string | null;
  @ApiProperty({ type: Number, nullable: true }) version: number | null;
  @ApiProperty({ type: Date, nullable: true }) decidedAt: Date | null;
  @ApiProperty({
    description:
      'Đã có bản mới hơn bản người dùng quyết gần nhất — app có thể hỏi lại.',
  })
  hasNewerVersion: boolean;
}

export class MyConsentsDto implements IMyConsentsDto {
  @ApiProperty({ type: () => [MyConsentItemDto] }) items: MyConsentItemDto[];
  @ApiProperty({
    enum: ConsentPurposes,
    isArray: true,
    description:
      'Mục BẮT BUỘC chưa đồng ý bản hiện hành — khác rỗng thì app hiện popup chặn.',
  })
  pending: ConsentPurpose[];
  @ApiProperty({
    enum: ConsentNotices,
    isArray: true,
    description:
      '`LOCATION_ASSUMED`: vị trí được ghi nhận đồng ý tự động cho tài khoản cũ — app báo cho người dùng và cho tắt.',
  })
  notices: ConsentNotice[];
}

export class RecordConsentBodyDto implements IRecordConsentBodyDto {
  @ApiProperty({ type: () => ConsentChoiceDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => ConsentChoiceDto)
  consent: ConsentChoiceDto;
}

export class AdminConsentDocumentDto implements IAdminConsentDocumentDto {
  @ApiProperty({ format: 'uuid' }) documentId: string;
  @ApiProperty({ enum: ConsentPurposes }) purpose: ConsentPurpose;
  @ApiProperty() required: boolean;
  @ApiProperty() version: number;
  @ApiProperty() title: string;
  @ApiProperty() summary: string;
  @ApiProperty() content: string;
  @ApiProperty() contentHash: string;
  @ApiProperty({ enum: ConsentDocumentStatuses }) status: ConsentDocumentStatus;
  @ApiProperty({ type: Date, nullable: true }) publishedAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}

export class AdminConsentDocumentsDto {
  @ApiProperty({ type: () => [AdminConsentDocumentDto] })
  documents: AdminConsentDocumentDto[];
}

export class ListConsentDocumentsQueryDto {
  @ApiPropertyOptional({ enum: ConsentPurposes })
  @IsOptional()
  @IsIn(ConsentPurposes)
  purpose?: ConsentPurpose;

  @ApiPropertyOptional({ enum: ConsentDocumentStatuses })
  @IsOptional()
  @IsIn(ConsentDocumentStatuses)
  status?: ConsentDocumentStatus;
}

export class ConsentDocumentDraftDto implements IConsentDocumentDraftInput {
  @ApiProperty({ enum: ConsentPurposes })
  @IsIn(ConsentPurposes)
  purpose: ConsentPurpose;

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  title: string;

  @ApiProperty({ minLength: 1, maxLength: 500 })
  @IsString()
  @Length(1, 500)
  summary: string;

  @ApiProperty({ minLength: 1, maxLength: 100000, description: 'Markdown.' })
  @IsString()
  @Length(1, 100000)
  content: string;
}

export class CreateConsentDocumentBodyDto implements ICreateConsentDocumentBodyDto {
  @ApiProperty({ type: () => ConsentDocumentDraftDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => ConsentDocumentDraftDto)
  document: ConsentDocumentDraftDto;
}

export class ConsentDocumentDraftPatchDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 200 })
  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 500 })
  @IsOptional()
  @IsString()
  @Length(1, 500)
  summary?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 100000 })
  @IsOptional()
  @IsString()
  @Length(1, 100000)
  content?: string;
}

export class UpdateConsentDocumentBodyDto implements IUpdateConsentDocumentBodyDto {
  @ApiProperty({ type: () => ConsentDocumentDraftPatchDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => ConsentDocumentDraftPatchDto)
  document: ConsentDocumentDraftPatchDto;
}

export class ConsentDocumentIdParamDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  documentId: string;
}

export class ConsentUserIdParamDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId: string;
}

export class UserConsentHistoryItemDto implements IUserConsentHistoryItemDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: ConsentPurposes }) purpose: ConsentPurpose;
  @ApiProperty({ format: 'uuid' }) documentId: string;
  @ApiProperty() version: number;
  @ApiProperty() contentHash: string;
  @ApiProperty({ enum: ConsentDecisions }) decision: ConsentDecision;
  @ApiProperty({ enum: ConsentSources }) source: ConsentSource;
  @ApiProperty({
    description: 'Có lưu băm IP — không bao giờ trả chính giá trị băm.',
  })
  hasIpHash: boolean;
  @ApiProperty() hasDeviceHash: boolean;
  @ApiProperty() createdAt: Date;
}

export class UserConsentHistoryDto {
  @ApiProperty({ type: () => [UserConsentHistoryItemDto] })
  items: UserConsentHistoryItemDto[];
}
