import {
  IGetMyConsentsUseCase,
  IRecordMyConsentUseCase,
} from '@/application/contracts/consent';
import {
  ConsentDocumentNotFoundException,
  ConsentDocumentOutdatedException,
  ConsentNotWithdrawableException,
} from '@/domain/exceptions';
import { IMyConsentsDto } from '@chantam.vn/chantam.core-lib/dto';
import {
  ApiTokenErrors,
  CurrentUser,
  IAuthPrincipal,
} from '@chantam/service.auth-lib';
import { ApiErrorResponses } from '@chantam/service.common-lib/decorators';
import { ResponseDto } from '@chantam/service.common-lib/dto';
import { Body, Controller, Get, Inject, Ip, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  MyConsentsDto,
  RecordConsentBodyDto,
} from '../../dto/consent/consent.dto';

@ApiTags('Đồng ý điều khoản')
@ApiBearerAuth()
@Controller('me/consents')
export class MyConsentController {
  public constructor(
    @Inject(IGetMyConsentsUseCase)
    private readonly getMine: IGetMyConsentsUseCase,
    @Inject(IRecordMyConsentUseCase)
    private readonly record: IRecordMyConsentUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Trạng thái đồng ý của chính chủ',
    description:
      'App gọi sau mỗi lần đăng nhập. `pending` khác rỗng (điều khoản bắt buộc có bản mới, hoặc ' +
      'tài khoản tạo trước khi có đồng ý) thì hiện popup chặn tới khi người dùng đồng ý. ' +
      '`notices` chứa `LOCATION_ASSUMED` khi vị trí của tài khoản cũ được ghi nhận tự động — ' +
      'app báo cho người dùng và cho tắt.\n\n' +
      'Không gắn vào `GET /auth/me`: route đó cố ý chỉ đọc token, không chạm database.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(MyConsentsDto) })
  @ApiErrorResponses(...ApiTokenErrors)
  public async get(
    @CurrentUser() principal: IAuthPrincipal,
  ): Promise<ResponseDto<IMyConsentsDto>> {
    const result = await this.getMine.handle({ userId: principal.userId });
    return ResponseDto.create<IMyConsentsDto>()
      .succeed()
      .attach(result)
      .build();
  }

  @Post()
  @ApiOperation({
    summary: 'Đồng ý hoặc rút đồng ý một mục đích',
    description:
      '`granted: true` ghi đồng ý trên đúng văn bản gửi lên — phải là bản đang công bố, nếu không ' +
      '409 `CONSENT_DOCUMENT_OUTDATED`. `granted: false` rút đồng ý mục TUỲ CHỌN (điều khoản ' +
      'bắt buộc không rút được — muốn ngừng thì xoá tài khoản). Rút `LOCATION` xoá vị trí mặc ' +
      'định ngay. Gửi lại đúng trạng thái đang có thì không ghi gì. Trả trạng thái sau khi ghi.\n\n' +
      'Mọi quyết định được lưu vĩnh viễn trong sổ đồng ý (không sửa/xoá được) kèm IP đã băm.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(MyConsentsDto) })
  @ApiErrorResponses(
    ...ApiTokenErrors,
    ConsentDocumentNotFoundException,
    ConsentDocumentOutdatedException,
    ConsentNotWithdrawableException,
  )
  public async decide(
    @CurrentUser() principal: IAuthPrincipal,
    @Body() body: RecordConsentBodyDto,
    @Ip() clientIp: string,
  ): Promise<ResponseDto<IMyConsentsDto>> {
    const result = await this.record.handle({
      userId: principal.userId,
      clientIp,
      consent: body.consent,
    });
    return ResponseDto.create<IMyConsentsDto>()
      .succeed()
      .attach(result)
      .build();
  }
}
