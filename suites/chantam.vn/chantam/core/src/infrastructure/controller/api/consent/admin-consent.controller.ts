import {
  ICreateConsentDocumentDraftUseCase,
  IGetUserConsentHistoryUseCase,
  IListConsentDocumentsUseCase,
  IPublishConsentDocumentUseCase,
  IUpdateConsentDocumentDraftUseCase,
} from '@/application/contracts/consent';
import {
  ConsentDocumentNotDraftException,
  ConsentDocumentNotFoundException,
} from '@/domain/exceptions';
import { IAdminConsentDocumentDto } from '@chantam.vn/chantam.core-lib/dto';
import {
  ApiTokenErrors,
  CurrentUser,
  IAuthPrincipal,
} from '@chantam/service.auth-lib';
import { ApiErrorResponses } from '@chantam/service.common-lib/decorators';
import { ResponseDto } from '@chantam/service.common-lib/dto';
import { ForbiddenException } from '@chantam/service.common-lib/exception';
import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AdminConsentDocumentDto,
  AdminConsentDocumentsDto,
  ConsentDocumentIdParamDto,
  ConsentUserIdParamDto,
  CreateConsentDocumentBodyDto,
  ListConsentDocumentsQueryDto,
  UpdateConsentDocumentBodyDto,
  UserConsentHistoryDto,
} from '../../dto/consent/consent.dto';
import { RequiresPermission } from '../../guards';

@ApiTags('Admin — Đồng ý điều khoản')
@ApiBearerAuth()
@Controller('admin')
export class AdminConsentController {
  public constructor(
    @Inject(IListConsentDocumentsUseCase)
    private readonly listUseCase: IListConsentDocumentsUseCase,
    @Inject(ICreateConsentDocumentDraftUseCase)
    private readonly createUseCase: ICreateConsentDocumentDraftUseCase,
    @Inject(IUpdateConsentDocumentDraftUseCase)
    private readonly updateUseCase: IUpdateConsentDocumentDraftUseCase,
    @Inject(IPublishConsentDocumentUseCase)
    private readonly publishUseCase: IPublishConsentDocumentUseCase,
    @Inject(IGetUserConsentHistoryUseCase)
    private readonly historyUseCase: IGetUserConsentHistoryUseCase,
  ) {}

  @Get('consent-documents')
  @RequiresPermission('consent.read')
  @ApiOperation({
    summary: 'Danh sách văn bản điều khoản (mọi phiên bản)',
    description:
      'Lọc theo `purpose`, `status`. Mới nhất trước trong mỗi mục đích.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(AdminConsentDocumentsDto) })
  @ApiErrorResponses(...ApiTokenErrors, ForbiddenException)
  public async list(
    @CurrentUser() principal: IAuthPrincipal,
    @Query() query: ListConsentDocumentsQueryDto,
  ): Promise<ResponseDto<AdminConsentDocumentsDto>> {
    const documents = await this.listUseCase.handle({
      actorUserId: principal.userId,
      purpose: query.purpose,
      status: query.status,
    });
    return ResponseDto.create<AdminConsentDocumentsDto>()
      .succeed()
      .attach({ documents })
      .build();
  }

  @Post('consent-documents')
  @RequiresPermission('consent.manage')
  @ApiOperation({
    summary: 'Tạo bản nháp phiên bản mới',
    description:
      '`version` tự tăng trong mục đích; `contentHash` do server tính. Bản nháp chưa ảnh hưởng ' +
      'người dùng cho tới khi công bố.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(AdminConsentDocumentDto) })
  @ApiErrorResponses(...ApiTokenErrors, ForbiddenException)
  public async create(
    @CurrentUser() principal: IAuthPrincipal,
    @Body() body: CreateConsentDocumentBodyDto,
  ): Promise<ResponseDto<IAdminConsentDocumentDto>> {
    const result = await this.createUseCase.handle({
      actorUserId: principal.userId,
      document: body.document,
    });
    return ResponseDto.create<IAdminConsentDocumentDto>()
      .succeed()
      .attach(result)
      .build();
  }

  @Patch('consent-documents/:documentId')
  @RequiresPermission('consent.manage')
  @ApiOperation({
    summary: 'Sửa bản nháp',
    description:
      'Chỉ sửa được bản `DRAFT`. Bản đã công bố là thứ người dùng đã đồng ý — muốn đổi thì tạo ' +
      'phiên bản mới (409 `CONSENT_DOCUMENT_NOT_DRAFT`).',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(AdminConsentDocumentDto) })
  @ApiErrorResponses(
    ...ApiTokenErrors,
    ForbiddenException,
    ConsentDocumentNotFoundException,
    ConsentDocumentNotDraftException,
  )
  public async update(
    @CurrentUser() principal: IAuthPrincipal,
    @Param() param: ConsentDocumentIdParamDto,
    @Body() body: UpdateConsentDocumentBodyDto,
  ): Promise<ResponseDto<IAdminConsentDocumentDto>> {
    const result = await this.updateUseCase.handle({
      actorUserId: principal.userId,
      documentId: param.documentId,
      document: body.document,
    });
    return ResponseDto.create<IAdminConsentDocumentDto>()
      .succeed()
      .attach(result)
      .build();
  }

  @Post('consent-documents/:documentId/publish')
  @RequiresPermission('consent.manage')
  @ApiOperation({
    summary: 'Công bố bản nháp',
    description:
      'Một transaction: bản đang công bố cùng mục đích chuyển `RETIRED`, bản này thành ' +
      '`PUBLISHED`, ghi audit log. Với `TERMS_AND_PRIVACY`, mọi người dùng sẽ thấy mục này trong ' +
      '`pending` của `GET /me/consents` và phải đồng ý lại. Không có body.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(AdminConsentDocumentDto) })
  @ApiErrorResponses(
    ...ApiTokenErrors,
    ForbiddenException,
    ConsentDocumentNotFoundException,
    ConsentDocumentNotDraftException,
  )
  public async publish(
    @CurrentUser() principal: IAuthPrincipal,
    @Param() param: ConsentDocumentIdParamDto,
  ): Promise<ResponseDto<IAdminConsentDocumentDto>> {
    const result = await this.publishUseCase.handle({
      actorUserId: principal.userId,
      documentId: param.documentId,
    });
    return ResponseDto.create<IAdminConsentDocumentDto>()
      .succeed()
      .attach(result)
      .build();
  }

  @Get('users/:userId/consents')
  @RequiresPermission('consent.read')
  @ApiOperation({
    summary: 'Lịch sử đồng ý của một người dùng',
    description:
      'Toàn bộ sổ, cũ trước, kèm phiên bản và `contentHash` của văn bản mỗi lần. Chỉ cho biết ' +
      'CÓ lưu băm IP/thiết bị hay không, không trả giá trị băm.',
  })
  @ApiOkResponse({ type: ResponseDto.forApi(UserConsentHistoryDto) })
  @ApiErrorResponses(...ApiTokenErrors, ForbiddenException)
  public async history(
    @CurrentUser() principal: IAuthPrincipal,
    @Param() param: ConsentUserIdParamDto,
  ): Promise<ResponseDto<UserConsentHistoryDto>> {
    const items = await this.historyUseCase.handle({
      actorUserId: principal.userId,
      userId: param.userId,
    });
    return ResponseDto.create<UserConsentHistoryDto>()
      .succeed()
      .attach({ items })
      .build();
  }
}
