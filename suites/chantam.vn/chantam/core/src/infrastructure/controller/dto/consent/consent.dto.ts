import { IConsentChoiceDto } from '@chantam.vn/chantam.core-lib/dto';
import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsUUID } from 'class-validator';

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
