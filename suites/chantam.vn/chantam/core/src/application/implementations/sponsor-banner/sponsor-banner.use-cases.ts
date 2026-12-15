import {
  ICreateSponsorBannerCommand,
  ICreateSponsorBannerUseCase,
  IDecideSponsorBannerApprovalCommand,
  IDecideSponsorBannerApprovalUseCase,
  IDeleteSponsorBannerCommand,
  IDeleteSponsorBannerResult,
  IDeleteSponsorBannerUseCase,
  IListAdminSponsorBannersCommand,
  IListAdminSponsorBannersUseCase,
  IPublicSponsorBannerDto,
  IRecordBannerClickCommand,
  IRecordBannerClickResult,
  IRecordBannerClickUseCase,
  IServeSponsorBannersCommand,
  IServeSponsorBannersResult,
  IServeSponsorBannersUseCase,
  ISetSponsorBannerActiveCommand,
  ISetSponsorBannerActiveUseCase,
  ISponsorBannerPageResult,
  IUpdateSponsorBannerCommand,
  IUpdateSponsorBannerUseCase,
  IWriteSponsorBannerInput,
} from '@/application/contracts/sponsor-banner';
import {
  CampaignPromotionNotEligibleException,
  CharityCampaignNotFoundException,
  SponsorBannerApprovalAlreadyDecidedException,
  SponsorBannerChangedSinceViewedException,
  SponsorBannerNotFoundException,
  SponsorBannerNotServingException,
} from '@/domain/exceptions';
import {
  IAdminConfigRepository,
  ICharityCampaignRepository,
  ISponsorBanner,
  ISponsorBannerRepository,
  IWriteSponsorBannerParams,
} from '@/domain/ports/repository';
import {
  AdminBannerSourceTypes,
  BannerDisplayType,
  BannerPlacement,
  MaxBannerPartnerNameLength,
  MaxBannerTitleLength,
  bannerDisplayTypeGaps,
  bannerGaps,
  bannerMediaGaps,
  campaignPromotionTargetUrl,
  defaultBannerDisplayType,
  isBannerImageUrl,
  secondaryImageAfterLegacyEdit,
} from '@chantam.vn/chantam.core-lib/models';
import {
  ForbiddenException,
  ValidationFailedException,
} from '@chantam/service.common-lib/exception';
import { Inject, Injectable } from '@nestjs/common';

/**
 * Cặp quyền RIÊNG, không dùng lại `campaign.*`.
 *
 * Duyệt một banner tài trợ là xác nhận với đối tác rằng nội dung của họ chạy đúng khung giờ
 * đã bán, và `impressionCount` là con số đối soát. Đó là một hành vi thương mại, khác việc
 * biên tập bố cục Home. Xem migration `1798600000000`.
 */
const ReadPermission = 'banner.read';
const WritePermission = 'banner.manage';

/** Số banner tối đa một lượt phục vụ. Trần để một `?limit=10000` không kéo cả bảng. */
const MaxServedBanners = 20;

/** Bỏ phần số liệu và liên hệ đối tác trước khi trả ra ngoài. */
function toPublic(banner: ISponsorBanner): IPublicSponsorBannerDto {
  return {
    globalId: banner.globalId,
    title: banner.title,
    imageUrl: banner.imageUrl,
    imageUrls: banner.imageUrls,
    videoUrl: banner.videoUrl,
    targetUrl: banner.targetUrl,
    placement: banner.placement,
    displayOrder: banner.displayOrder,
    partnerName: banner.partnerName,
    sourceType: banner.sourceType,
    sourceId: banner.sourceId,
    displayType: banner.displayType,
    startsAt: banner.startsAt,
    endsAt: banner.endsAt,
  };
}

/**
 * Trường Admin KHÔNG được đổi trên hàng `CAMPAIGN` (15/11): link do server dựng về đúng chiến
 * dịch, và tên đối tác là ảnh chụp tên chiến dịch. Để Admin sửa là để banner "của chiến dịch
 * X" trỏ đi nơi khác.
 */
const CampaignLockedFields = [
  'targetUrl',
  'partnerName',
  'partnerContact',
] as const;

const ImageUrlGap = 'imageUrl phải là một đường dẫn https';

/**
 * Ảnh và video (15/12): tối đa 2 ảnh + 1 video, tối thiểu 1 ảnh.
 *
 * `imageUrls` là bộ ảnh ĐẦY ĐỦ — gửi một ảnh nghĩa là gỡ ảnh 2. `imageUrl` lẻ là đường của
 * app/CMS cũ và chỉ chạm ảnh 1. Gửi cả hai mà khác nhau thì không đoán bên nào đúng.
 */
function prepareMedia(input: Partial<IWriteSponsorBannerInput>): {
  gaps: string[];
  changes: Partial<IWriteSponsorBannerParams>;
} {
  const gaps: string[] = [];
  const changes: {
    imageUrl?: string;
    secondaryImageUrl?: string | null;
    videoUrl?: string | null;
  } = {};
  const images = input.imageUrls;

  if (images !== undefined) {
    gaps.push(...bannerMediaGaps({ imageUrls: images }));
    if (
      input.imageUrl !== undefined &&
      Array.isArray(images) &&
      input.imageUrl !== images[0]
    )
      gaps.push(
        'imageUrl phải trùng imageUrls[0] — gửi một trong hai, hoặc cả hai cùng ảnh 1',
      );
    if (gaps.length === 0) {
      changes.imageUrl = images[0];
      changes.secondaryImageUrl = images[1] ?? null;
    }
  } else if (input.imageUrl !== undefined) {
    // Lượt tạo đã có `bannerGaps` kiểm; lượt sửa thì kiểm ở đây để trả 400 thay vì 500 từ
    // `CHK_sponsor_banners_image_url`.
    if (!isBannerImageUrl(input.imageUrl)) gaps.push(ImageUrlGap);
    changes.imageUrl = input.imageUrl;
  }

  if (input.videoUrl !== undefined) {
    if (input.videoUrl !== null && !isBannerImageUrl(input.videoUrl))
      gaps.push('videoUrl phải là một đường dẫn https');
    else changes.videoUrl = input.videoUrl;
  }
  return { gaps, changes };
}

/**
 * Đọc và kiểm phần thân chung của một lượt ghi.
 *
 * `partial` phân biệt lượt TẠO với lượt SỬA: lúc tạo thì mọi trường bắt buộc phải có, lúc
 * sửa thì chỉ kiểm những trường người gọi gửi. Gộp hai lối vào một hàm vì bộ luật phải
 * giống nhau — một bản chép thứ hai là một chỗ để đường sửa lỏng hơn đường tạo, và lúc đó
 * một banner hợp lệ sửa một lần thành banner sai.
 */
function prepareWrite(
  input: Partial<IWriteSponsorBannerInput>,
  options: { partial: boolean },
): Partial<IWriteSponsorBannerParams> {
  const changes: Record<string, unknown> = {};

  const partnerName = input.partnerName?.trim();
  const title = input.title?.trim();
  const startsAt =
    input.startsAt === undefined ? undefined : new Date(input.startsAt);
  const endsAt =
    input.endsAt === undefined ? undefined : new Date(input.endsAt);

  const media = prepareMedia(input);

  if (!options.partial) {
    const gaps = bannerGaps({
      partnerName: partnerName ?? '',
      title: title ?? '',
      placement: input.placement,
      imageUrl: input.imageUrls === undefined ? input.imageUrl : undefined,
      targetUrl: input.targetUrl,
      startsAt: startsAt ?? new Date(Number.NaN),
      endsAt: endsAt ?? new Date(Number.NaN),
    })
      // Đã gửi `imageUrls` thì `prepareMedia` kiểm bộ ảnh — không báo thêm lỗi `imageUrl`.
      .filter((gap) => input.imageUrls === undefined || gap !== ImageUrlGap)
      .concat(media.gaps);
    if (gaps.length > 0) throw new ValidationFailedException(gaps);
  } else {
    // Lượt sửa: kiểm TỪNG trường được gửi, bằng đúng những phép kiểm của `bannerGaps`.
    // Dựng một bản ghi giả rồi gọi `bannerGaps` ở đây sẽ báo lỗi cho các trường KHÔNG gửi.
    const gaps: string[] = [];

    if (partnerName !== undefined) {
      if (partnerName.length === 0) gaps.push('partnerName không được rỗng');
      if (partnerName.length > MaxBannerPartnerNameLength)
        gaps.push(`partnerName không vượt ${MaxBannerPartnerNameLength} ký tự`);
    }
    if (title !== undefined) {
      if (title.length === 0) gaps.push('title không được rỗng');
      if (title.length > MaxBannerTitleLength)
        gaps.push(`title không vượt ${MaxBannerTitleLength} ký tự`);
    }
    if (startsAt !== undefined && !Number.isFinite(startsAt.getTime()))
      gaps.push('startsAt không phải thời điểm hợp lệ');
    if (endsAt !== undefined && !Number.isFinite(endsAt.getTime()))
      gaps.push('endsAt không phải thời điểm hợp lệ');
    // Chỉ so được khi CẢ HAI mốc cùng gửi. Gửi một mốc lẻ thì ràng buộc
    // `CHK_sponsor_banners_window` là lớp chặn — và nó phải là lớp chặn, vì mốc kia nằm
    // trong database chứ không trong request.
    if (
      startsAt !== undefined &&
      endsAt !== undefined &&
      Number.isFinite(startsAt.getTime()) &&
      Number.isFinite(endsAt.getTime()) &&
      endsAt.getTime() <= startsAt.getTime()
    )
      gaps.push('endsAt phải sau startsAt');

    gaps.push(...media.gaps);
    if (gaps.length > 0) throw new ValidationFailedException(gaps);
  }

  Object.assign(changes, media.changes);
  if (partnerName !== undefined) changes.partnerName = partnerName;
  if (input.partnerContact !== undefined)
    // `null` là "xoá liên hệ" — trường duy nhất của banner được xoá.
    changes.partnerContact = input.partnerContact?.trim() || null;
  if (title !== undefined) changes.title = title;
  if (input.targetUrl !== undefined) changes.targetUrl = input.targetUrl;
  if (input.placement !== undefined)
    changes.placement = input.placement as BannerPlacement;
  if (input.displayType !== undefined)
    changes.displayType = input.displayType as BannerDisplayType;
  if (input.displayOrder !== undefined)
    changes.displayOrder = input.displayOrder;
  if (startsAt !== undefined) changes.startsAt = startsAt;
  if (endsAt !== undefined) changes.endsAt = endsAt;

  return changes as Partial<IWriteSponsorBannerParams>;
}

type MutableChanges = {
  -readonly [
    K in keyof IWriteSponsorBannerParams
  ]?: IWriteSponsorBannerParams[K];
};

/**
 * Chiến dịch Admin chọn trong dropdown (08/12): phải còn (chưa xoá), đã duyệt và đang mở — cùng
 * luật với đề xuất của chủ chiến dịch. Sau đó chiến dịch đóng thì `ServingFilter` tự cất banner.
 */
async function loadSelectableCampaign(
  campaigns: ICharityCampaignRepository,
  campaignId: string,
) {
  const campaign = await campaigns.findByGlobalId(campaignId);
  if (!campaign) throw new CharityCampaignNotFoundException();
  if (campaign.approvalStatus !== 'APPROVED' || !campaign.isActive)
    throw new CampaignPromotionNotEligibleException();
  return campaign;
}

const CampaignLinkLockedMessage =
  'targetUrl của banner gắn chiến dịch do server dựng — bỏ gắn chiến dịch (campaignId: null) rồi mới đổi link';

@Injectable()
export class CreateSponsorBannerUseCase implements ICreateSponsorBannerUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
    @Inject(ICharityCampaignRepository)
    private readonly campaigns: ICharityCampaignRepository,
  ) {}

  public async handle(
    command: ICreateSponsorBannerCommand,
  ): Promise<ISponsorBanner> {
    if (!(await this.admin.hasPermission(command.actorUserId, WritePermission)))
      throw new ForbiddenException();

    // Nguồn: Admin chọn ADMIN hoặc SPONSORED. `CAMPAIGN` chỉ sinh từ đường owner — nhận nó
    // ở đây là một banner "của chiến dịch" mà không chiến dịch nào biết. Chọn chiến dịch thì
    // mặc định là ADMIN: banner đối tác không thuộc chiến dịch nào (CHECK cấm).
    const sourceType =
      command.sourceType ?? (command.campaignId ? 'ADMIN' : 'SPONSORED');
    if (!(AdminBannerSourceTypes as readonly string[]).includes(sourceType))
      throw new ValidationFailedException([
        `sourceType phải là một trong: ${AdminBannerSourceTypes.join(', ')}`,
      ]);
    if (command.campaignId && sourceType !== 'ADMIN')
      throw new ValidationFailedException([
        'Chỉ banner nguồn ADMIN gắn được chiến dịch',
      ]);

    let input = command;
    if (command.campaignId) {
      const campaign = await loadSelectableCampaign(
        this.campaigns,
        command.campaignId,
      );
      const link = campaignPromotionTargetUrl(campaign.globalId);
      if (command.targetUrl !== undefined && command.targetUrl !== link)
        throw new ValidationFailedException([CampaignLinkLockedMessage]);
      input = {
        ...command,
        campaignId: campaign.globalId,
        targetUrl: link,
        partnerName:
          command.partnerName ??
          campaign.title.slice(0, MaxBannerPartnerNameLength),
      };
    }

    const prepared = prepareWrite(input, { partial: false });

    const placement = prepared.placement as BannerPlacement;
    const displayType =
      prepared.displayType ?? defaultBannerDisplayType(placement);
    const pairGaps = bannerDisplayTypeGaps(placement, displayType);
    if (pairGaps.length > 0) throw new ValidationFailedException(pairGaps);

    // UC-POST-04: banner Admin tạo thì người tạo cũng là người duyệt, nên vào thẳng
    // `APPROVED`. Đề xuất từ chiến dịch đi đường riêng và vào `PENDING_APPROVAL`.
    return this.repository.create({
      ...(prepared as IWriteSponsorBannerParams),
      displayType,
      displayOrder: prepared.displayOrder ?? 1,
      partnerContact: prepared.partnerContact ?? null,
      secondaryImageUrl: prepared.secondaryImageUrl ?? null,
      videoUrl: prepared.videoUrl ?? null,
      createdBy: command.actorUserId,
      sourceType: sourceType as 'ADMIN' | 'SPONSORED',
      sourceId: input.campaignId ?? null,
      approvalStatus: 'APPROVED',
      approvedBy: command.actorUserId,
    });
  }
}

@Injectable()
export class UpdateSponsorBannerUseCase implements IUpdateSponsorBannerUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
    @Inject(ICharityCampaignRepository)
    private readonly campaigns: ICharityCampaignRepository,
  ) {}

  public async handle(
    command: IUpdateSponsorBannerCommand,
  ): Promise<ISponsorBanner> {
    if (!(await this.admin.hasPermission(command.actorUserId, WritePermission)))
      throw new ForbiddenException();

    const changes: MutableChanges = prepareWrite(command, { partial: true });

    // Đọc hàng đang lưu TRƯỚC khi ghi: cặp vị trí–kiểu phải kiểm trên giá trị SAU khi trộn
    // (gửi mỗi `placement: APP_SPLASH` lên một hàng `BANNER` thì CHECK database ném 500), và
    // hàng `CAMPAIGN` khoá vài trường.
    const current = await this.repository.findByGlobalId(command.bannerId);
    if (!current) throw new SponsorBannerNotFoundException();

    if (
      secondaryImageAfterLegacyEdit({
        newImageUrl: changes.imageUrl,
        newSecondaryImageUrl: changes.secondaryImageUrl,
        currentSecondaryImageUrl: current.secondaryImageUrl,
      }) === null
    )
      changes.secondaryImageUrl = null;

    if (current.sourceType === 'CAMPAIGN') {
      // Khoá là chặn ĐỔI, không chặn GỬI LẠI: form sửa gửi cả khối đọc về, nên giá trị
      // giống bản đang lưu (sau chuẩn hoá của `prepareWrite`) được bỏ khỏi lượt ghi.
      const locked = CampaignLockedFields.filter((field) => {
        if (changes[field] === undefined) return false;
        if (changes[field] === current[field]) {
          delete changes[field];
          return false;
        }
        return true;
      });
      if (locked.length > 0)
        throw new ValidationFailedException([
          `Banner đề xuất từ chiến dịch không đổi được: ${locked.join(', ')}`,
        ]);
    }

    // Gắn / đổi / bỏ chiến dịch (08/12). Gửi lại đúng chiến dịch đang gắn là "không đổi" — form
    // gửi cả khối, và chiến dịch đã đóng thì banner cũ vẫn phải sửa được tiêu đề.
    if (
      command.campaignId !== undefined &&
      command.campaignId !== current.sourceId
    ) {
      if (current.sourceType !== 'ADMIN')
        throw new ValidationFailedException([
          'Chỉ banner nguồn ADMIN gắn được chiến dịch',
        ]);
      if (command.campaignId === null) changes.sourceId = null;
      else {
        const campaign = await loadSelectableCampaign(
          this.campaigns,
          command.campaignId,
        );
        const link = campaignPromotionTargetUrl(campaign.globalId);
        if (changes.targetUrl !== undefined && changes.targetUrl !== link)
          throw new ValidationFailedException([CampaignLinkLockedMessage]);
        changes.sourceId = campaign.globalId;
        changes.targetUrl = link;
      }
    }

    // Banner ADMIN còn gắn chiến dịch sau lượt này: link khoá về đúng chiến dịch đó.
    const linkedCampaign =
      current.sourceType === 'ADMIN'
        ? changes.sourceId !== undefined
          ? changes.sourceId
          : current.sourceId
        : null;
    if (linkedCampaign && changes.targetUrl !== undefined) {
      if (changes.targetUrl !== campaignPromotionTargetUrl(linkedCampaign))
        throw new ValidationFailedException([CampaignLinkLockedMessage]);
      if (changes.targetUrl === current.targetUrl) delete changes.targetUrl;
    }

    if (changes.placement !== undefined || changes.displayType !== undefined) {
      const pairGaps = bannerDisplayTypeGaps(
        changes.placement ?? current.placement,
        changes.displayType ?? current.displayType,
      );
      if (pairGaps.length > 0) throw new ValidationFailedException(pairGaps);
    }

    // Admin sửa KHÔNG đổi trạng thái duyệt — Admin chính là người duyệt.
    const updated = await this.repository.update({
      bannerId: command.bannerId,
      changes,
    });
    if (!updated) throw new SponsorBannerNotFoundException();

    return updated;
  }
}

@Injectable()
export class ListAdminSponsorBannersUseCase implements IListAdminSponsorBannersUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IListAdminSponsorBannersCommand,
  ): Promise<ISponsorBannerPageResult> {
    if (!(await this.admin.hasPermission(command.actorUserId, ReadPermission)))
      throw new ForbiddenException();

    return this.repository.listForAdmin({
      limit: command.limit,
      offset: command.offset,
      placement: command.placement,
      approvalStatus: command.approvalStatus,
      sourceType: command.sourceType,
      sourceId: command.sourceId,
    });
  }
}

@Injectable()
export class DecideSponsorBannerApprovalUseCase implements IDecideSponsorBannerApprovalUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IDecideSponsorBannerApprovalCommand,
  ): Promise<ISponsorBanner> {
    if (!(await this.admin.hasPermission(command.actorUserId, WritePermission)))
      throw new ForbiddenException();

    const note = command.note?.trim() || null;
    // Từ chối mà không nói vì sao thì owner không biết sửa gì để gửi lại (15/11).
    if (!command.approve && note === null)
      throw new ValidationFailedException(['note: phải ghi lý do khi từ chối']);

    let expectedUpdatedAt: Date | null = null;
    if (command.expectedUpdatedAt !== undefined) {
      expectedUpdatedAt = new Date(command.expectedUpdatedAt);
      if (!Number.isFinite(expectedUpdatedAt.getTime()))
        throw new ValidationFailedException([
          'expectedUpdatedAt không phải thời điểm hợp lệ',
        ]);
    }

    const outcome = await this.repository.decideApproval({
      bannerId: command.bannerId,
      approverId: command.actorUserId,
      approve: command.approve,
      note,
      expectedUpdatedAt,
    });

    switch (outcome.kind) {
      case 'DECIDED':
        return outcome.banner;
      case 'NOT_FOUND':
        throw new SponsorBannerNotFoundException();
      // Không còn `PENDING_APPROVAL` — một Admin khác đã xử lý.
      case 'ALREADY_DECIDED':
        throw new SponsorBannerApprovalAlreadyDecidedException();
      // Còn chờ duyệt nhưng nội dung đã đổi sau khi Admin mở.
      case 'CHANGED':
        throw new SponsorBannerChangedSinceViewedException();
    }
  }
}

@Injectable()
export class SetSponsorBannerActiveUseCase implements ISetSponsorBannerActiveUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: ISetSponsorBannerActiveCommand,
  ): Promise<ISponsorBanner> {
    if (!(await this.admin.hasPermission(command.actorUserId, WritePermission)))
      throw new ForbiddenException();

    const updated = await this.repository.setActive({
      bannerId: command.bannerId,
      isActive: command.isActive,
    });
    if (!updated) throw new SponsorBannerNotFoundException();

    return updated;
  }
}

@Injectable()
export class DeleteSponsorBannerUseCase implements IDeleteSponsorBannerUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
    @Inject(IAdminConfigRepository)
    private readonly admin: IAdminConfigRepository,
  ) {}

  public async handle(
    command: IDeleteSponsorBannerCommand,
  ): Promise<IDeleteSponsorBannerResult> {
    if (!(await this.admin.hasPermission(command.actorUserId, WritePermission)))
      throw new ForbiddenException();

    if (!(await this.repository.softDelete(command.bannerId)))
      throw new SponsorBannerNotFoundException();

    return { deleted: true };
  }
}

@Injectable()
export class ServeSponsorBannersUseCase implements IServeSponsorBannersUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
  ) {}

  public async handle(
    command: IServeSponsorBannersCommand,
  ): Promise<IServeSponsorBannersResult> {
    const banners = await this.repository.findServing({
      placement: command.placement,
      limit: Math.min(command.limit, MaxServedBanners),
    });

    // Đếm lượt hiển thị SAU khi đã có danh sách, và một câu cho cả dải.
    //
    // Lỗi đếm KHÔNG được làm hỏng lượt đọc: banner không hiện vì hụt một con số thống kê là
    // đổi một sự cố nhỏ thành một khoảng trống trên trang chủ. Vẫn `await` để lỗi không
    // thành unhandled rejection.
    try {
      await this.repository.recordImpressions(
        banners.map((banner) => banner.globalId),
      );
    } catch {
      // Cố ý nuốt. Xem docblock ngay trên.
    }

    return { banners: banners.map(toPublic) };
  }
}

@Injectable()
export class RecordBannerClickUseCase implements IRecordBannerClickUseCase {
  public constructor(
    @Inject(ISponsorBannerRepository)
    private readonly repository: ISponsorBannerRepository,
  ) {}

  public async handle(
    command: IRecordBannerClickCommand,
  ): Promise<IRecordBannerClickResult> {
    const banner = await this.repository.findByGlobalId(command.bannerId);
    if (!banner) throw new SponsorBannerNotFoundException();

    // Khác lượt hiển thị: lỗi ở đây KHÔNG nuốt. Một lượt bấm là hành động có chủ ý của
    // người dùng và là con số đối soát trực tiếp với đối tác — mất nó là mất doanh thu đã
    // phát sinh, nên người gọi phải biết.
    if (!(await this.repository.recordClick(command.bannerId)))
      throw new SponsorBannerNotServingException();

    return { targetUrl: banner.targetUrl };
  }
}
