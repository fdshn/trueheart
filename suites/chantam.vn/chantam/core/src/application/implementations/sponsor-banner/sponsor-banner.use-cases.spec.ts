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
  ICharityCampaign,
  ICharityCampaignRepository,
  ISponsorBanner,
  ISponsorBannerRepository,
} from '@/domain/ports/repository';
import {
  ForbiddenException,
  ValidationFailedException,
} from '@chantam/service.common-lib/exception';
import {
  CreateSponsorBannerUseCase,
  DecideSponsorBannerApprovalUseCase,
  ListAdminSponsorBannersUseCase,
  RecordBannerClickUseCase,
  ServeSponsorBannersUseCase,
  UpdateSponsorBannerUseCase,
} from './sponsor-banner.use-cases';

const ActorId = 'actor';
const Hour = 3_600_000;

function banner(overrides: Partial<ISponsorBanner> = {}): ISponsorBanner {
  const startsAt = new Date(Date.now() - Hour);
  return {
    globalId: 'banner-1',
    sourceType: 'SPONSORED',
    sourceId: null,
    requestedBy: null,
    displayType: 'SLIDER',
    partnerName: 'Công ty TNHH An Lạc',
    partnerContact: 'lienhe@anlac.vn',
    title: 'Mùa Vu Lan An Lạc',
    imageUrl: 'https://cdn.chantam.vn/banners/vu-lan.jpg',
    secondaryImageUrl: null,
    imageUrls: ['https://cdn.chantam.vn/banners/vu-lan.jpg'],
    videoUrl: null,
    targetUrl: 'https://anlac.vn/vu-lan',
    placement: 'HOME_HERO',
    displayOrder: 1,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 30 * 24 * Hour),
    isActive: true,
    approvalStatus: 'APPROVED',
    approvalNote: null,
    approvedAt: new Date(),
    approvedBy: ActorId,
    impressionCount: 0,
    clickCount: 0,
    clickThroughRate: null,
    createdBy: ActorId,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeRepository(): jest.Mocked<ISponsorBannerRepository> {
  return {
    create: jest.fn().mockResolvedValue(banner()),
    // Lượt sửa đọc hàng đang lưu trước (cặp vị trí–kiểu sau khi trộn, khoá trường của hàng
    // CAMPAIGN). Mặc định trả một banner đối tác hợp lệ.
    findByGlobalId: jest.fn().mockResolvedValue(banner()),
    findServing: jest.fn().mockResolvedValue([]),
    listForAdmin: jest.fn(),
    update: jest.fn(),
    decideApproval: jest.fn(),
    setActive: jest.fn(),
    softDelete: jest.fn(),
    recordImpressions: jest.fn().mockResolvedValue(undefined),
    recordClick: jest.fn(),
    createCampaignPromotion: jest.fn(),
    listByCampaign: jest.fn(),
    findCampaignPromotion: jest.fn(),
    updateCampaignPromotion: jest.fn(),
  } as unknown as jest.Mocked<ISponsorBannerRepository>;
}

function makeAdmin(granted: boolean) {
  return {
    hasPermission: jest.fn().mockResolvedValue(granted),
  } as unknown as jest.Mocked<IAdminConfigRepository>;
}

const CampaignId = '0b6f0000-0000-4000-8000-0000000000c1';

function makeCampaigns(
  campaign: Partial<ICharityCampaign> | null = {},
): jest.Mocked<ICharityCampaignRepository> {
  return {
    findByGlobalId: jest.fn().mockResolvedValue(
      campaign === null
        ? null
        : {
            globalId: CampaignId,
            title: 'Áo ấm vùng cao',
            approvalStatus: 'APPROVED',
            isActive: true,
            ...campaign,
          },
    ),
  } as unknown as jest.Mocked<ICharityCampaignRepository>;
}

function writeInput(overrides: Record<string, unknown> = {}) {
  const startsAt = new Date(Date.now() + Hour);
  return {
    partnerName: 'Công ty TNHH An Lạc',
    title: 'Mùa Vu Lan An Lạc',
    imageUrl: 'https://cdn.chantam.vn/banners/vu-lan.jpg',
    targetUrl: 'https://anlac.vn/vu-lan',
    placement: 'HOME_HERO',
    startsAt: startsAt.toISOString(),
    endsAt: new Date(startsAt.getTime() + 30 * 24 * Hour).toISOString(),
    ...overrides,
  };
}

describe('CreateSponsorBannerUseCase', () => {
  it('đòi banner.manage, không đòi campaign.manage', async () => {
    const repository = makeRepository();
    const admin = makeAdmin(true);

    await new CreateSponsorBannerUseCase(
      repository,
      admin,
      makeCampaigns(),
    ).handle({
      ...writeInput(),
      actorUserId: ActorId,
    });

    // Cặp quyền RIÊNG: duyệt banner là hành vi thương mại, khác biên tập bố cục Home.
    expect(admin.hasPermission).toHaveBeenCalledWith(ActorId, 'banner.manage');
  });

  it('không có quyền thì ForbiddenException và KHÔNG ghi gì', async () => {
    const repository = makeRepository();
    await expect(
      new CreateSponsorBannerUseCase(
        repository,
        makeAdmin(false),
        makeCampaigns(),
      ).handle({
        ...writeInput(),
        actorUserId: ActorId,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('kiểm quyền TRƯỚC khi kiểm nội dung', async () => {
    // Người không được tạo gửi banner rác phải nhận 403, không phải một danh sách lỗi nội
    // dung tiết lộ rằng sửa xong thì sẽ tạo được.
    await expect(
      new CreateSponsorBannerUseCase(
        makeRepository(),
        makeAdmin(false),
        makeCampaigns(),
      ).handle({
        ...writeInput({ targetUrl: 'javascript:alert(1)', partnerName: '' }),
        actorUserId: ActorId,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('Phase 1 vào thẳng APPROVED, approvedBy là người tạo', async () => {
    const repository = makeRepository();

    await new CreateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      ...writeInput(),
      actorUserId: ActorId,
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        approvalStatus: 'APPROVED',
        approvedBy: ActorId,
        createdBy: ActorId,
      }),
    );
  });

  it('displayOrder mặc định 1, partnerContact mặc định null', async () => {
    const repository = makeRepository();

    await new CreateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      ...writeInput(),
      actorUserId: ActorId,
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ displayOrder: 1, partnerContact: null }),
    );
  });

  it('targetUrl javascript: bị từ chối', async () => {
    const repository = makeRepository();
    await expect(
      new CreateSponsorBannerUseCase(
        repository,
        makeAdmin(true),
        makeCampaigns(),
      ).handle({
        ...writeInput({ targetUrl: 'javascript:alert(1)' }),
        actorUserId: ActorId,
      }),
    ).rejects.toThrow(ValidationFailedException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('vị trí ngoài allowlist bị từ chối', async () => {
    await expect(
      new CreateSponsorBannerUseCase(
        makeRepository(),
        makeAdmin(true),
        makeCampaigns(),
      ).handle({
        ...writeInput({ placement: 'trang-chu' }),
        actorUserId: ActorId,
      }),
    ).rejects.toThrow(ValidationFailedException);
  });
});

describe('UpdateSponsorBannerUseCase', () => {
  it('chỉ gửi những trường có mặt xuống repository', async () => {
    const repository = makeRepository();
    repository.update.mockResolvedValue(banner({ title: 'Tên mới' }));

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      title: 'Tên mới',
    });

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { title: 'Tên mới' },
    });
  });

  it('partnerContact: null là "xoá liên hệ", không ném lỗi trên .trim() (CMS B12)', async () => {
    const repository = makeRepository();
    repository.update.mockResolvedValue(banner());

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      partnerContact: null,
    });

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { partnerContact: null },
    });
  });

  it('gửi MỘT mốc lẻ thì không tự ném — ràng buộc database là lớp chặn', async () => {
    // Mốc kia nằm trong database chứ không trong request, nên use case không có cơ sở để
    // so. Ném ở đây là từ chối một lượt sửa hợp lệ.
    const repository = makeRepository();
    repository.update.mockResolvedValue(banner());

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      endsAt: new Date(Date.now() + 99 * Hour).toISOString(),
    });

    expect(repository.update).toHaveBeenCalled();
  });

  it('gửi CẢ HAI mốc sai thứ tự thì ném ngay', async () => {
    const repository = makeRepository();
    const now = Date.now();
    await expect(
      new UpdateSponsorBannerUseCase(
        repository,
        makeAdmin(true),
        makeCampaigns(),
      ).handle({
        actorUserId: ActorId,
        bannerId: 'banner-1',
        startsAt: new Date(now + 2 * Hour).toISOString(),
        endsAt: new Date(now + Hour).toISOString(),
      }),
    ).rejects.toThrow(ValidationFailedException);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('banner không tồn tại thì NotFound', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(null);
    repository.update.mockResolvedValue(null);

    await expect(
      new UpdateSponsorBannerUseCase(
        repository,
        makeAdmin(true),
        makeCampaigns(),
      ).handle({
        actorUserId: ActorId,
        bannerId: 'khong-co',
        title: 'x',
      }),
    ).rejects.toThrow(SponsorBannerNotFoundException);
  });
});

describe('Banner nguồn và kiểu hiển thị (15/11)', () => {
  it('Admin tạo không gửi displayType -> mặc định theo vị trí, nguồn mặc định SPONSORED', async () => {
    const repository = makeRepository();

    await new CreateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      ...writeInput({ placement: 'HOME_HERO' }),
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        displayType: 'SLIDER',
        sourceType: 'SPONSORED',
      }),
    );
  });

  it('Admin tạo chọn nguồn ADMIN được', async () => {
    const repository = makeRepository();

    await new CreateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      ...writeInput({ sourceType: 'ADMIN', displayType: 'BANNER' }),
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: 'ADMIN', displayType: 'BANNER' }),
    );
  });

  it.each([
    [{ placement: 'APP_SPLASH', displayType: 'BANNER' }],
    [{ placement: 'HOME_HERO', displayType: 'FULLSCREEN' }],
    [{ sourceType: 'CAMPAIGN' }],
  ])('Admin tạo với %p -> 400, không ghi gì', async (overrides) => {
    const repository = makeRepository();

    await expect(
      new CreateSponsorBannerUseCase(
        repository,
        makeAdmin(true),
        makeCampaigns(),
      ).handle({
        actorUserId: ActorId,
        ...writeInput(overrides),
      }),
    ).rejects.toThrow(ValidationFailedException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('[RF3] sửa một phần chỉ đổi placement sang APP_SPLASH trên hàng BANNER -> 400', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(
      banner({ placement: 'HOME_INLINE', displayType: 'BANNER' }),
    );

    await expect(
      new UpdateSponsorBannerUseCase(
        repository,
        makeAdmin(true),
        makeCampaigns(),
      ).handle({
        actorUserId: ActorId,
        bannerId: 'banner-1',
        placement: 'APP_SPLASH',
      }),
    ).rejects.toThrow(ValidationFailedException);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('đổi cả placement APP_SPLASH lẫn displayType FULLSCREEN thì được', async () => {
    const repository = makeRepository();
    repository.update.mockResolvedValue(banner());

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      placement: 'APP_SPLASH',
      displayType: 'FULLSCREEN',
    });

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { placement: 'APP_SPLASH', displayType: 'FULLSCREEN' },
    });
  });

  it.each(['targetUrl', 'partnerName', 'partnerContact'])(
    'hàng CAMPAIGN: Admin không đổi được %s',
    async (field) => {
      const repository = makeRepository();
      repository.findByGlobalId.mockResolvedValue(
        banner({ sourceType: 'CAMPAIGN', sourceId: 'campaign-1' }),
      );

      await expect(
        new UpdateSponsorBannerUseCase(
          repository,
          makeAdmin(true),
          makeCampaigns(),
        ).handle({
          actorUserId: ActorId,
          bannerId: 'banner-1',
          [field]: field === 'targetUrl' ? 'https://khac.vn' : 'Đối tác khác',
        }),
      ).rejects.toThrow(ValidationFailedException);
      expect(repository.update).not.toHaveBeenCalled();
    },
  );

  it('hàng CAMPAIGN: form gửi lại đúng 3 trường khoá như đang lưu thì vẫn sửa được tiêu đề', async () => {
    const repository = makeRepository();
    const current = banner({
      sourceType: 'CAMPAIGN',
      sourceId: 'campaign-1',
      targetUrl: 'chantam://campaign/campaign-1',
    });
    repository.findByGlobalId.mockResolvedValue(current);
    repository.update.mockResolvedValue(banner());

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      targetUrl: current.targetUrl,
      partnerName: `  ${current.partnerName} `,
      partnerContact: current.partnerContact,
      title: 'Tiêu đề mới',
    });

    // Trường khoá không đổi thì không ghi lại — chỉ tiêu đề đi xuống repository.
    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { title: 'Tiêu đề mới' },
    });
  });

  it('hàng CAMPAIGN: liên hệ đang trống, form gửi null thì không coi là đổi', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(
      banner({
        sourceType: 'CAMPAIGN',
        sourceId: 'campaign-1',
        partnerContact: null,
      }),
    );
    repository.update.mockResolvedValue(banner());

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      partnerContact: null,
      displayOrder: 3,
    });

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { displayOrder: 3 },
    });
  });

  it('hàng CAMPAIGN: lỗi chỉ kể trường thật sự bị đổi', async () => {
    const repository = makeRepository();
    const current = banner({ sourceType: 'CAMPAIGN', sourceId: 'campaign-1' });
    repository.findByGlobalId.mockResolvedValue(current);

    const error = await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    )
      .handle({
        actorUserId: ActorId,
        bannerId: 'banner-1',
        targetUrl: 'https://khac.vn',
        partnerName: current.partnerName,
        partnerContact: current.partnerContact,
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationFailedException);
    expect(String(error)).toContain('targetUrl');
    expect(String(error)).not.toContain('partnerName');
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('hàng CAMPAIGN: Admin đổi thứ tự được, không đụng trạng thái duyệt', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(
      banner({ sourceType: 'CAMPAIGN', sourceId: 'campaign-1' }),
    );
    repository.update.mockResolvedValue(banner());

    await new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    ).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      displayOrder: 7,
    });

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { displayOrder: 7 },
    });
  });

  it('danh sách Admin chuyển lọc nguồn và chiến dịch xuống repository', async () => {
    const repository = makeRepository();
    repository.listForAdmin.mockResolvedValue({ items: [], total: 0 });

    await new ListAdminSponsorBannersUseCase(
      repository,
      makeAdmin(true),
    ).handle({
      actorUserId: ActorId,
      limit: 10,
      offset: 0,
      sourceType: 'CAMPAIGN',
      sourceId: 'campaign-1',
    });

    expect(repository.listForAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: 'CAMPAIGN',
        sourceId: 'campaign-1',
      }),
    );
  });
});

describe('Banner Admin gắn chiến dịch (dropdown, 08/12)', () => {
  const Link = `chantam://campaign/${CampaignId}`;
  const linkedRow = (overrides: Partial<ISponsorBanner> = {}) =>
    banner({
      sourceType: 'ADMIN',
      sourceId: CampaignId,
      targetUrl: Link,
      ...overrides,
    });
  const create = (
    input: Record<string, unknown>,
    campaigns = makeCampaigns(),
    repository = makeRepository(),
  ) =>
    new CreateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      campaigns,
    ).handle({ actorUserId: ActorId, ...writeInput(input) } as never);
  const update = (
    current: ISponsorBanner,
    input: Record<string, unknown>,
    campaigns = makeCampaigns(),
    repository = makeRepository(),
  ) => {
    repository.findByGlobalId.mockResolvedValue(current);
    repository.update.mockResolvedValue(current);
    return new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      campaigns,
    ).handle({ actorUserId: ActorId, bannerId: current.globalId, ...input });
  };

  it('chọn chiến dịch: server tự dựng link, lấy tên chiến dịch làm đối tác, lưu liên kết, nguồn ADMIN', async () => {
    const repository = makeRepository();

    await create(
      { campaignId: CampaignId, targetUrl: undefined, partnerName: undefined },
      makeCampaigns(),
      repository,
    );

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: 'ADMIN',
        sourceId: CampaignId,
        targetUrl: Link,
        partnerName: 'Áo ấm vùng cao',
      }),
    );
  });

  it('gửi kèm đúng link chiến dịch thì vẫn nhận', async () => {
    const repository = makeRepository();

    await create(
      { campaignId: CampaignId, targetUrl: Link },
      makeCampaigns(),
      repository,
    );

    expect(repository.create).toHaveBeenCalled();
  });

  it('link khác chiến dịch đã chọn bị từ chối', async () => {
    const repository = makeRepository();

    await expect(
      create(
        { campaignId: CampaignId, targetUrl: 'https://khac.vn' },
        makeCampaigns(),
        repository,
      ),
    ).rejects.toBeInstanceOf(ValidationFailedException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('banner SPONSORED không gắn được chiến dịch', async () => {
    await expect(
      create({ campaignId: CampaignId, sourceType: 'SPONSORED' }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
  });

  it('chiến dịch không tồn tại -> 404 chiến dịch', async () => {
    await expect(
      create({ campaignId: CampaignId }, makeCampaigns(null)),
    ).rejects.toBeInstanceOf(CharityCampaignNotFoundException);
  });

  it.each([
    ['chưa duyệt', { approvalStatus: 'PENDING_APPROVAL' }],
    ['đã đóng', { isActive: false }],
  ])('chiến dịch %s thì không chọn được', async (_label, campaign) => {
    await expect(
      create({ campaignId: CampaignId }, makeCampaigns(campaign as never)),
    ).rejects.toBeInstanceOf(CampaignPromotionNotEligibleException);
  });

  it('không chọn chiến dịch thì vẫn phải có link như cũ', async () => {
    await expect(create({ targetUrl: undefined })).rejects.toBeInstanceOf(
      ValidationFailedException,
    );
  });

  it('sửa: gắn chiến dịch vào banner ADMIN -> lưu liên kết và link chiến dịch', async () => {
    const repository = makeRepository();

    await update(
      banner({ sourceType: 'ADMIN' }),
      { campaignId: CampaignId },
      makeCampaigns(),
      repository,
    );

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: expect.objectContaining({
        sourceId: CampaignId,
        targetUrl: Link,
      }),
    });
  });

  it('sửa: gửi lại đúng chiến dịch đang gắn thì không kiểm lại — chiến dịch đã đóng vẫn sửa được tiêu đề', async () => {
    const repository = makeRepository();
    const campaigns = makeCampaigns({ isActive: false });

    await update(
      linkedRow(),
      { campaignId: CampaignId, targetUrl: Link, title: 'Tiêu đề mới' },
      campaigns,
      repository,
    );

    expect(campaigns.findByGlobalId).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { title: 'Tiêu đề mới' },
    });
  });

  it('sửa: campaignId null -> bỏ liên kết, được đổi link', async () => {
    const repository = makeRepository();

    await update(
      linkedRow(),
      { campaignId: null, targetUrl: 'https://khac.vn' },
      makeCampaigns(),
      repository,
    );

    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { sourceId: null, targetUrl: 'https://khac.vn' },
    });
  });

  it('sửa: banner đang gắn chiến dịch không đổi được link nếu không bỏ liên kết', async () => {
    await expect(
      update(linkedRow(), { targetUrl: 'https://khac.vn' }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
  });

  it.each([
    ['SPONSORED', banner()],
    [
      'CAMPAIGN',
      banner({
        sourceType: 'CAMPAIGN',
        sourceId: 'khac',
        targetUrl: 'chantam://campaign/khac',
      }),
    ],
  ])('sửa: banner %s không đổi được chiến dịch', async (_label, current) => {
    await expect(
      update(current, { campaignId: CampaignId }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
  });
});

describe('DecideSponsorBannerApprovalUseCase (15/11)', () => {
  const decide = (
    repository: jest.Mocked<ISponsorBannerRepository>,
    command: Record<string, unknown>,
  ) =>
    new DecideSponsorBannerApprovalUseCase(repository, makeAdmin(true)).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      approve: true,
      ...command,
    } as never);

  it.each([undefined, '   '])(
    'từ chối mà lý do là %p -> 400, không ghi gì',
    async (note) => {
      const repository = makeRepository();

      await expect(
        decide(repository, { approve: false, note }),
      ).rejects.toThrow(ValidationFailedException);
      expect(repository.decideApproval).not.toHaveBeenCalled();
    },
  );

  it('duyệt không cần lý do; không gửi expectedUpdatedAt thì truyền null', async () => {
    const repository = makeRepository();
    repository.decideApproval.mockResolvedValue({
      kind: 'DECIDED',
      banner: banner(),
    });

    await decide(repository, {});

    expect(repository.decideApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        approve: true,
        note: null,
        expectedUpdatedAt: null,
      }),
    );
  });

  it('expectedUpdatedAt được chuyển thành Date', async () => {
    const repository = makeRepository();
    repository.decideApproval.mockResolvedValue({
      kind: 'DECIDED',
      banner: banner(),
    });

    await decide(repository, { expectedUpdatedAt: '2026-11-15T01:02:03.456Z' });

    expect(
      repository.decideApproval.mock.calls[0][0].expectedUpdatedAt?.toISOString(),
    ).toBe('2026-11-15T01:02:03.456Z');
  });

  it.each([
    ['CHANGED', SponsorBannerChangedSinceViewedException],
    ['ALREADY_DECIDED', SponsorBannerApprovalAlreadyDecidedException],
    ['NOT_FOUND', SponsorBannerNotFoundException],
  ] as const)('kết quả %s -> exception tương ứng', async (kind, exception) => {
    const repository = makeRepository();
    repository.decideApproval.mockResolvedValue({ kind } as never);

    await expect(decide(repository, {})).rejects.toThrow(exception);
  });
});

describe('ServeSponsorBannersUseCase', () => {
  it('bỏ số liệu và liên hệ đối tác khỏi bộ trường công khai', async () => {
    const repository = makeRepository();
    repository.findServing.mockResolvedValue([
      banner({ impressionCount: 999, clickCount: 42 }),
    ]);

    const result = await new ServeSponsorBannersUseCase(repository).handle({
      placement: 'HOME_HERO',
      limit: 5,
    });

    expect(Object.keys(result.banners[0]).sort()).toEqual([
      'displayOrder',
      'displayType',
      'endsAt',
      'globalId',
      'imageUrl',
      'imageUrls',
      'partnerName',
      'placement',
      'sourceId',
      'sourceType',
      'startsAt',
      'targetUrl',
      'title',
      'videoUrl',
    ]);
  });

  it('kẹp limit về trần, không để ?limit=10000 kéo cả bảng', async () => {
    const repository = makeRepository();

    await new ServeSponsorBannersUseCase(repository).handle({
      placement: 'HOME_HERO',
      limit: 10_000,
    });

    expect(repository.findServing).toHaveBeenCalledWith({
      placement: 'HOME_HERO',
      limit: 20,
    });
  });

  it('lỗi khi đếm lượt hiển thị KHÔNG làm hỏng lượt đọc', async () => {
    // Banner không hiện vì hụt một con số thống kê là đổi một sự cố nhỏ thành một khoảng
    // trống trên trang chủ.
    const repository = makeRepository();
    repository.findServing.mockResolvedValue([banner()]);
    repository.recordImpressions.mockRejectedValue(new Error('database sập'));

    const result = await new ServeSponsorBannersUseCase(repository).handle({
      placement: 'HOME_HERO',
      limit: 5,
    });

    expect(result.banners).toHaveLength(1);
  });

  it('không có banner nào thì không gọi recordImpressions', async () => {
    const repository = makeRepository();
    repository.findServing.mockResolvedValue([]);

    await new ServeSponsorBannersUseCase(repository).handle({
      placement: 'HOME_HERO',
      limit: 5,
    });

    expect(repository.recordImpressions).toHaveBeenCalledWith([]);
  });
});

describe('RecordBannerClickUseCase', () => {
  it('trả targetUrl từ server, không để client dùng bản đã cache', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(
      banner({ targetUrl: 'https://anlac.vn/link-moi' }),
    );
    repository.recordClick.mockResolvedValue(true);

    const result = await new RecordBannerClickUseCase(repository).handle({
      bannerId: 'banner-1',
    });

    expect(result.targetUrl).toBe('https://anlac.vn/link-moi');
  });

  it('banner hết hợp đồng thì NotServing — lỗi KHÔNG bị nuốt', async () => {
    // Khác lượt hiển thị: một lượt bấm là con số đối soát trực tiếp với đối tác, nên mất nó
    // là mất doanh thu đã phát sinh và người gọi phải biết.
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(banner());
    repository.recordClick.mockResolvedValue(false);

    await expect(
      new RecordBannerClickUseCase(repository).handle({ bannerId: 'banner-1' }),
    ).rejects.toThrow(SponsorBannerNotServingException);
  });

  it('banner không tồn tại thì NotFound', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(null);

    await expect(
      new RecordBannerClickUseCase(repository).handle({ bannerId: 'khong-co' }),
    ).rejects.toThrow(SponsorBannerNotFoundException);
    expect(repository.recordClick).not.toHaveBeenCalled();
  });
});

describe('Banner nhiều ảnh + video (15/12)', () => {
  const A = 'https://cdn.chantam.vn/banners/a.jpg';
  const B = 'https://cdn.chantam.vn/banners/b.jpg';
  const V = 'https://cdn.chantam.vn/banners/v.mp4';

  function create(repository = makeRepository()) {
    return new CreateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    );
  }
  function update(repository = makeRepository()) {
    repository.update.mockResolvedValue(banner());
    return new UpdateSponsorBannerUseCase(
      repository,
      makeAdmin(true),
      makeCampaigns(),
    );
  }

  it('tạo với 2 ảnh + video: ảnh 1 vào imageUrl, ảnh 2 và video vào cột riêng', async () => {
    const repository = makeRepository();
    await create(repository).handle({
      ...writeInput({ imageUrl: undefined, imageUrls: [A, B], videoUrl: V }),
      actorUserId: ActorId,
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        imageUrl: A,
        secondaryImageUrl: B,
        videoUrl: V,
      }),
    );
  });

  it('tạo kiểu cũ chỉ gửi imageUrl: không ảnh 2, không video', async () => {
    const repository = makeRepository();
    await create(repository).handle({
      ...writeInput({ imageUrl: A }),
      actorUserId: ActorId,
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        imageUrl: A,
        secondaryImageUrl: null,
        videoUrl: null,
      }),
    );
  });

  it('tạo không có ảnh nào -> 400', async () => {
    const repository = makeRepository();
    await expect(
      create(repository).handle({
        ...writeInput({ imageUrl: undefined, imageUrls: [] }),
        actorUserId: ActorId,
      }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('3 ảnh, ảnh trùng, video http -> 400', async () => {
    for (const media of [
      { imageUrls: [A, B, 'https://cdn.chantam.vn/c.jpg'] },
      { imageUrls: [A, A] },
      { imageUrls: [A], videoUrl: 'http://cdn.chantam.vn/v.mp4' },
    ]) {
      await expect(
        create().handle({
          ...writeInput({ imageUrl: undefined, ...media }),
          actorUserId: ActorId,
        }),
      ).rejects.toBeInstanceOf(ValidationFailedException);
    }
  });

  it('gửi cả imageUrl lẫn imageUrls mà ảnh 1 khác nhau -> 400', async () => {
    await expect(
      create().handle({
        ...writeInput({ imageUrl: B, imageUrls: [A] }),
        actorUserId: ActorId,
      }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
  });

  it('gửi cả imageUrl lẫn imageUrls khớp nhau thì nhận', async () => {
    const repository = makeRepository();
    await create(repository).handle({
      ...writeInput({ imageUrl: A, imageUrls: [A, B] }),
      actorUserId: ActorId,
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ imageUrl: A, secondaryImageUrl: B }),
    );
  });

  it('sửa imageUrls 1 ảnh -> xoá ảnh 2', async () => {
    const repository = makeRepository();
    await update(repository).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      imageUrls: [A],
    });
    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { imageUrl: A, secondaryImageUrl: null },
    });
  });

  it('sửa videoUrl null -> xoá video; không gửi ảnh thì không đụng ảnh', async () => {
    const repository = makeRepository();
    await update(repository).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      videoUrl: null,
    });
    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { videoUrl: null },
    });
  });

  it('sửa kiểu cũ chỉ gửi imageUrl -> chỉ đổi ảnh 1, giữ ảnh 2', async () => {
    const repository = makeRepository();
    await update(repository).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      imageUrl: A,
    });
    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { imageUrl: A },
    });
  });

  it('sửa kiểu cũ: imageUrl trùng ảnh 2 đang lưu -> gỡ ảnh 2, không thành [B, B]', async () => {
    const repository = makeRepository();
    repository.findByGlobalId.mockResolvedValue(
      banner({ imageUrl: A, secondaryImageUrl: B, imageUrls: [A, B] }),
    );
    await update(repository).handle({
      actorUserId: ActorId,
      bannerId: 'banner-1',
      imageUrl: B,
    });
    expect(repository.update).toHaveBeenCalledWith({
      bannerId: 'banner-1',
      changes: { imageUrl: B, secondaryImageUrl: null },
    });
  });

  it('sửa kiểu cũ: imageUrl http -> 400, không để CHECK database ném 500', async () => {
    const repository = makeRepository();
    await expect(
      update(repository).handle({
        actorUserId: ActorId,
        bannerId: 'banner-1',
        imageUrl: 'http://cdn.chantam.vn/a.jpg',
      }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('sửa imageUrls rỗng -> 400', async () => {
    await expect(
      update().handle({
        actorUserId: ActorId,
        bannerId: 'banner-1',
        imageUrls: [],
      }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
  });

  it('bản công khai trả imageUrls và videoUrl', async () => {
    const repository = makeRepository();
    repository.findServing.mockResolvedValue([
      banner({
        imageUrl: A,
        secondaryImageUrl: B,
        imageUrls: [A, B],
        videoUrl: V,
      }),
    ]);
    const result = await new ServeSponsorBannersUseCase(repository).handle({
      placement: 'HOME_HERO',
      limit: 5,
    });
    expect(result.banners[0]).toMatchObject({
      imageUrl: A,
      imageUrls: [A, B],
      videoUrl: V,
    });
  });
});
