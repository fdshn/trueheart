import { IGetCurrentConsentDocumentsUseCase } from '@/application/contracts/consent';
import { Public } from '@chantam/service.auth-lib';
import { ResponseDto } from '@chantam/service.common-lib/dto';
import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentConsentDocumentsDto } from '../../dto/consent/consent.dto';

/**
 * Văn bản điều khoản đang công bố — CÔNG KHAI vì người dùng phải đọc và đồng ý TRƯỚC khi có
 * tài khoản. File riêng như `sponsor-banner-public.controller.ts`.
 */
@ApiTags('Đồng ý điều khoản')
@Controller('consent-documents')
export class ConsentPublicController {
  public constructor(
    @Inject(IGetCurrentConsentDocumentsUseCase)
    private readonly getCurrent: IGetCurrentConsentDocumentsUseCase,
  ) {}

  @Get('current')
  @Public()
  @ApiOperation({
    summary: 'Văn bản điều khoản đang hiệu lực',
    description:
      'Không cần token. Mỗi mục đích một bản: `TERMS_AND_PRIVACY` (bắt buộc, luôn đứng đầu), ' +
      '`LOCATION`, `PROMOTIONAL_NOTIFICATIONS`. App hiện `summary` cạnh ô đồng ý, `content` khi ' +
      'mở xem toàn văn, rồi gửi `documentId` của các mục đã tick vào `registration.consents` ' +
      'của `POST /auth/register`.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(CurrentConsentDocumentsDto) })
  public async current(): Promise<ResponseDto<CurrentConsentDocumentsDto>> {
    const documents = await this.getCurrent.handle({});
    return ResponseDto.create<CurrentConsentDocumentsDto>()
      .succeed()
      .attach({ documents })
      .build();
  }
}
