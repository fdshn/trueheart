import {
  CategoryNotFoundException,
  PostHasLiveTransactionException,
  PostInvalidStateException,
  PostSosNotAllowedException,
} from '@/domain/exceptions';
import {
  ICategoryRepository,
  IEntitlementRepository,
  IPostRepository,
} from '@/domain/ports/repository';
import {
  DeliveryMethods,
  GiftPostConditions,
  PaymentMethods,
  PostSelectionModes,
  PostTypes,
  ShipPayers,
} from '@chantam.vn/chantam.core-lib/consts';
import { IPostEntity } from '@chantam.vn/chantam.core-lib/entities';
import {
  ForbiddenException,
  ValidationFailedException,
} from '@chantam/service.common-lib/exception';
import { UpdatePostUseCase } from './update-post.use-case';

const PostId = '11111111-1111-1111-1111-111111111111';
const AuthorId = '22222222-2222-2222-2222-222222222222';

function makePost(overrides: Partial<IPostEntity> = {}): IPostEntity {
  return {
    id: 1,
    globalId: PostId,
    postType: PostTypes.OFFER,
    authorId: AuthorId,
    categoryId: '30000000-0000-4000-8000-000000000001',
    title: 'Xe đạp cũ',
    description: 'Còn dùng tốt',
    location: { lat: 10.7724, lng: 106.698 },
    areaLabel: 'Quận 1, TP.HCM',
    status: 'PUBLISHED' as never,
    totalQuantity: 1,
    remainingQuantity: 1,
    details: { condition: 'USED', estimatedValue: 1_500_000 },
    expiresAt: null,
    renewedCount: 0,
    reactionCount: 0,
    commentCount: 0,
    shareCount: 0,
    viewCount: 0,
    isSos: false,
    deliveryMethod: null,
    shipPayer: null,
    shippingFee: null,
    charityTransferStatus: null,
    charityTransferRequestedAt: null,
    charityTransferNote: null,
    shareCode: 'K7MQ2XRP9A',
    selectionMode: PostSelectionModes.OPTIMAL,
    selectionDeadline: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  };
}

function setup(overrides: Partial<IPostEntity> = {}) {
  const post = makePost(overrides);
  const posts = {
    findOneBy: jest.fn(async () => post),
    updateOwnedContent: jest.fn(
      async (params: { changes: Partial<IPostEntity> }) => ({
        ...post,
        ...params.changes,
      }),
    ),
  };
  const categories = {
    findOneBy: jest.fn(async () => ({
      isActive: true,
      deletedAt: null,
      // Mảng RỖNG = nhận mọi loại bài, tức mặc định không siết gì. Kiểu trường
      // ghi tường minh: để TypeScript tứ suy thì nó ra `never[]`, và ca nào muốn
      // `mockResolvedValueOnce` với một loại bài thật sẽ không biên dịch được.
      postTypes: [] as PostTypes[],
    })),
    findAncestorChain: jest.fn(async () => [
      { categoryId: 'danh-muc-moi', isActive: true },
    ]),
  };
  const entitlements = {
    getCapability: jest.fn(async () => ({ allowed: true })),
  };
  const useCase = new UpdatePostUseCase(
    posts as unknown as IPostRepository,
    categories as unknown as ICategoryRepository,
    entitlements as unknown as IEntitlementRepository,
  );
  return { post, posts, categories, entitlements, useCase };
}

describe('UpdatePostUseCase', () => {
  it('updates full content without changing type/status/expiry or pending requests', async () => {
    const { useCase, posts, post } = setup();
    const result = await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: {
        title: 'Xe mới',
        categoryId: '30000000-0000-4000-8000-000000000002',
        totalQuantity: 5,
        isSos: true,
        deliveryMethod: DeliveryMethods.GIVER_SHIPS,
        shipPayer: ShipPayers.GIVER,
        condition: GiftPostConditions.NEW,
        estimatedValue: 20,
      },
    });
    expect(posts.updateOwnedContent).toHaveBeenCalledWith(
      expect.objectContaining({
        authorId: AuthorId,
        expectedUpdatedAt: post.updatedAt,
        changes: expect.objectContaining({
          totalQuantity: 5,
          remainingQuantity: 5,
          isSos: true,
        }),
      }),
    );
    const changes = posts.updateOwnedContent.mock.calls[0][0].changes;
    expect(changes).not.toHaveProperty('status');
    expect(changes).not.toHaveProperty('postType');
    expect(changes).not.toHaveProperty('expiresAt');
    expect(changes).not.toHaveProperty('authorId');
    expect(result.post.title).toBe('Xe mới');
  });

  it.each(['REJECTED', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'ARCHIVED'])(
    'blocks terminal/removed state %s',
    async (status) => {
      const { useCase, posts } = setup({ status: status as never });
      await expect(
        useCase.handle({
          postId: PostId,
          userId: AuthorId,
          post: { title: 'Xe mới' },
        }),
      ).rejects.toBeInstanceOf(PostInvalidStateException);
      expect(posts.updateOwnedContent).not.toHaveBeenCalled();
    },
  );
  // Cả hai tên: `DELIVERING` đã bị loại khỏi đường GHI ngày 29/09, nhưng hàng rào
  // ĐỌC vẫn phải nhận nó — xem `LiveTransactionGiftPostStatuses`.
  it.each(['RESERVED', 'DELIVERING'])(
    'blocks live state %s',
    async (status) => {
      const { useCase } = setup({ status: status as never });
      await expect(
        useCase.handle({
          postId: PostId,
          userId: AuthorId,
          post: { title: 'Xe mới' },
        }),
      ).rejects.toBeInstanceOf(PostHasLiveTransactionException);
    },
  );
  it('checks ownership before writing', async () => {
    const { useCase, posts } = setup();
    await expect(
      useCase.handle({
        postId: PostId,
        userId: 'other',
        post: { title: 'Xe mới' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });
  it('preserves allocated stock while changing quantity', async () => {
    const { useCase, posts } = setup({
      totalQuantity: 5,
      remainingQuantity: 3,
    });
    await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: { totalQuantity: 4 },
    });
    expect(posts.updateOwnedContent.mock.calls[0][0].changes).toMatchObject({
      totalQuantity: 4,
      remainingQuantity: 2,
    });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { totalQuantity: 2 },
      }),
    ).rejects.toThrow();
  });
  it('validates changed category and SOS permission', async () => {
    const { useCase, categories, entitlements } = setup();
    categories.findOneBy.mockResolvedValueOnce({
      isActive: false,
      deletedAt: null,
      postTypes: [],
    });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { categoryId: 'other' },
      }),
    ).rejects.toBeInstanceOf(CategoryNotFoundException);
    entitlements.getCapability.mockResolvedValueOnce({ allowed: false });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { isSos: true },
      }),
    ).rejects.toBeInstanceOf(PostSosNotAllowedException);
  });
  it('supports CLASSIFIED condition/price/negotiable but rejects OFFER-only value', async () => {
    const { useCase, posts } = setup({ postType: PostTypes.CLASSIFIED });
    await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: {
        price: 100,
        negotiable: true,
        condition: GiftPostConditions.USED,
      },
    });
    expect(
      posts.updateOwnedContent.mock.calls[0][0].changes.details,
    ).toMatchObject({ price: 100, negotiable: true });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { estimatedValue: 100 },
      }),
    ).rejects.toThrow();
  });
  it('CLASSIFIED sửa được phương thức thanh toán, lưu đã chuẩn hoá (14/12)', async () => {
    const { useCase, posts } = setup({
      postType: PostTypes.CLASSIFIED,
      details: { price: 100, paymentMethods: [PaymentMethods.CASH] },
    });
    await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: {
        paymentMethods: [PaymentMethods.BANK_TRANSFER, PaymentMethods.CASH],
      },
    });
    expect(posts.updateOwnedContent.mock.calls[0][0].changes.details).toEqual({
      price: 100,
      paymentMethods: [PaymentMethods.CASH, PaymentMethods.BANK_TRANSFER],
    });
  });
  it('bài không phải rao bán gửi paymentMethods thì 400 (14/12)', async () => {
    const { useCase, posts } = setup({ postType: PostTypes.OFFER });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { paymentMethods: [PaymentMethods.CASH] },
      }),
    ).rejects.toBeInstanceOf(ValidationFailedException);
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });
  it('WANTED supports quantity and content but not condition/price', async () => {
    const { useCase } = setup({ postType: PostTypes.WANTED });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { totalQuantity: 3 },
      }),
    ).resolves.toBeDefined();
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { condition: GiftPostConditions.USED },
      }),
    ).rejects.toThrow();
    await expect(
      useCase.handle({ postId: PostId, userId: AuthorId, post: { price: 1 } }),
    ).rejects.toThrow();
  });
  it('changing ship delivery to pickup or negotiation clears payer', async () => {
    const { useCase, posts } = setup({
      deliveryMethod: DeliveryMethods.GIVER_SHIPS,
      shipPayer: ShipPayers.GIVER,
    });
    await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: { deliveryMethod: null },
    });
    expect(posts.updateOwnedContent.mock.calls[0][0].changes).toMatchObject({
      deliveryMethod: null,
      shipPayer: null,
      shippingFee: null,
    });
    await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: { deliveryMethod: DeliveryMethods.SELF_PICKUP },
    });
    expect(
      posts.updateOwnedContent.mock.calls[1][0].changes.shipPayer,
    ).toBeNull();
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { deliveryMethod: null, shipPayer: ShipPayers.GIVER },
      }),
    ).rejects.toThrow();
  });

  it('không chuyển bài sang danh mục không nhận loại của nó', async () => {
    // Đường TẠO đã chặn tứ 30/09, nhưng đường SỬA thì không: tạo bài OFFER ở một
    // danh mục hợp lệ rồi `PATCH` sang danh mục khai `{WANTED}` là tới đúng chỗ mà
    // đường tạo vừa đóng.
    const { useCase, posts, categories } = setup({
      postType: PostTypes.OFFER,
    });
    categories.findOneBy.mockResolvedValueOnce({
      isActive: true,
      deletedAt: null,
      postTypes: [PostTypes.WANTED],
    });
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { categoryId: 'chi-nhan-wanted' },
      }),
    ).rejects.toThrow();
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });

  it('không chuyển bài sang danh mục có TỔ TIÊN đã tắt', async () => {
    const { useCase, posts, categories } = setup();
    categories.findAncestorChain.mockResolvedValueOnce([
      { categoryId: 'con-dang-bat', isActive: true },
      { categoryId: 'cha-da-tat', isActive: false },
    ]);
    await expect(
      useCase.handle({
        postId: PostId,
        userId: AuthorId,
        post: { categoryId: 'con-dang-bat' },
      }),
    ).rejects.toThrow();
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });

  it('danh mục khai danh sách RỐNG thì chuyển được như cũ', async () => {
    const { useCase, posts } = setup();
    await useCase.handle({
      postId: PostId,
      userId: AuthorId,
      post: { categoryId: 'danh-muc-moi' },
    });
    expect(posts.updateOwnedContent).toHaveBeenCalled();
  });
});

describe('UpdatePostUseCase · điều kiện cho/nhận `requirements` (15/11)', () => {
  const update = (useCase: UpdatePostUseCase, post: Record<string, unknown>) =>
    useCase.handle({ postId: PostId, userId: AuthorId, post } as never);

  it('OFFER đổi requirements, giữ các khoá details khác', async () => {
    const { useCase, posts } = setup();

    await update(useCase, { requirements: '  Tự đến lấy  ' });

    expect(posts.updateOwnedContent.mock.calls[0][0].changes.details).toEqual({
      condition: 'USED',
      estimatedValue: 1_500_000,
      requirements: 'Tự đến lấy',
    });
  });

  it('WANTED gửi null thì xoá requirements', async () => {
    const { useCase, posts } = setup({
      postType: PostTypes.WANTED,
      details: { requirements: 'Cũ' },
    });

    await update(useCase, { requirements: null });

    expect(posts.updateOwnedContent.mock.calls[0][0].changes.details).toEqual({
      requirements: null,
    });
  });

  it('không gửi requirements thì details không bị đụng tới', async () => {
    const { useCase, posts } = setup({
      details: { condition: 'USED', requirements: 'Giữ nguyên' },
    });

    await update(useCase, { title: 'Xe đạp cũ còn tốt' });

    expect(
      posts.updateOwnedContent.mock.calls[0][0].changes.details,
    ).toBeUndefined();
  });

  it('bài CLASSIFIED gửi requirements thì bị từ chối', async () => {
    const { useCase, posts } = setup({ postType: PostTypes.CLASSIFIED });

    await expect(
      update(useCase, { requirements: 'Không mặc cả' }),
    ).rejects.toThrow('requirements chỉ áp dụng cho bài OFFER và WANTED');
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });
});

describe('UpdatePostUseCase · phí ship và availableDay (16/11)', () => {
  const update = (useCase: UpdatePostUseCase, post: Record<string, unknown>) =>
    useCase.handle({ postId: PostId, userId: AuthorId, post } as never);

  it('đặt shippingFee trên bài GIVER_SHIPS', async () => {
    const { useCase, posts } = setup({
      deliveryMethod: DeliveryMethods.GIVER_SHIPS,
    });
    await update(useCase, { shippingFee: 25_000 });
    expect(posts.updateOwnedContent.mock.calls[0][0].changes).toMatchObject({
      shippingFee: 25_000,
    });
  });

  it('shippingFee trên bài tự đến lấy -> 400', async () => {
    const { useCase, posts } = setup({
      deliveryMethod: DeliveryMethods.SELF_PICKUP,
    });
    await expect(update(useCase, { shippingFee: 25_000 })).rejects.toThrow(
      'shippingFee chỉ khai được khi deliveryMethod là GIVER_SHIPS',
    );
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });

  it('[RF1] đổi sang tự đến lấy -> phí ship tự về null', async () => {
    const { useCase, posts } = setup({
      deliveryMethod: DeliveryMethods.GIVER_SHIPS,
      shippingFee: 30_000,
    });
    await update(useCase, { deliveryMethod: DeliveryMethods.SELF_PICKUP });
    expect(posts.updateOwnedContent.mock.calls[0][0].changes).toMatchObject({
      shippingFee: null,
    });
  });

  it('[RF4] PATCH gửi availableDay -> 400, không âm thầm bỏ qua', async () => {
    const { useCase, posts } = setup({ postType: PostTypes.WANTED });
    await expect(update(useCase, { availableDay: 10 })).rejects.toThrow(
      ValidationFailedException,
    );
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });
});

describe('UpdatePostUseCase · chất lượng tối thiểu bài Muốn xin (2026-12-02)', () => {
  const update = (useCase: UpdatePostUseCase, post: Record<string, unknown>) =>
    useCase.handle({ postId: PostId, userId: AuthorId, post } as never);
  const wanted = (details: Record<string, unknown>) =>
    setup({ postType: PostTypes.WANTED, details });
  const savedDetails = (posts: ReturnType<typeof setup>['posts']) =>
    posts.updateOwnedContent.mock.calls[0][0].changes.details;
  const nonPhysical = {
    isActive: true,
    deletedAt: null,
    postTypes: [] as PostTypes[],
    isPhysical: false,
  };

  it('đổi sang danh mục phi vật thể (không gửi minimumCondition) → xoá minimumCondition', async () => {
    const { useCase, posts, categories } = wanted({
      requirements: null,
      minimumCondition: 'NEW',
    });
    categories.findOneBy.mockResolvedValue(nonPhysical as never);
    await update(useCase, { categoryId: 'danh-muc-moi' });
    expect(savedDetails(posts)).toEqual({
      requirements: null,
      minimumCondition: null,
    });
  });

  it('đổi sang danh mục phi vật thể + gửi NEW → 400, không lưu', async () => {
    const { useCase, posts, categories } = wanted({ minimumCondition: null });
    categories.findOneBy.mockResolvedValue(nonPhysical as never);
    await expect(
      update(useCase, { categoryId: 'danh-muc-moi', minimumCondition: 'NEW' }),
    ).rejects.toThrow(ValidationFailedException);
    expect(posts.updateOwnedContent).not.toHaveBeenCalled();
  });

  it('gửi null → xoá; gửi USED → ghi, giữ các khoá khác', async () => {
    const first = wanted({ requirements: 'Cũ', minimumCondition: 'NEW' });
    await update(first.useCase, { minimumCondition: null });
    expect(savedDetails(first.posts)).toEqual({
      requirements: 'Cũ',
      minimumCondition: null,
    });
    const second = wanted({ requirements: 'Cũ', minimumCondition: null });
    await update(second.useCase, { minimumCondition: 'USED' });
    expect(savedDetails(second.posts)).toEqual({
      requirements: 'Cũ',
      minimumCondition: 'USED',
    });
  });

  it('không gửi, giữ danh mục → details không bị đụng tới', async () => {
    const { useCase, posts } = wanted({ minimumCondition: 'LIKE_NEW' });
    await update(useCase, { title: 'Cần áo ấm' });
    expect(savedDetails(posts)).toBeUndefined();
  });

  it('bài cũ không có khoá minimumCondition, sửa title → không lỗi, details giữ nguyên', async () => {
    const { useCase, posts } = wanted({ requirements: 'Cũ' });
    await update(useCase, { title: 'Cần chăn bông' });
    expect(savedDetails(posts)).toBeUndefined();
  });

  it('bài OFFER gửi minimumCondition → 400', async () => {
    const { useCase } = setup();
    await expect(update(useCase, { minimumCondition: 'USED' })).rejects.toThrow(
      'minimumCondition chỉ áp dụng cho bài WANTED',
    );
  });

  it('gửi NOT_APPLICABLE → 400', async () => {
    const { useCase } = wanted({});
    await expect(
      update(useCase, { minimumCondition: 'NOT_APPLICABLE' }),
    ).rejects.toThrow(ValidationFailedException);
  });
});
