import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePostBodyDto } from './create-post.dto';

const common = {
  title: 'Bài đăng canonical dùng chung',
  description: 'Mô tả đủ dài cho Generic MVP của mọi loại bài đăng.',
  categoryId: '30000000-0000-4000-8000-000000000001',
  location: { lat: 10.7724, lng: 106.698 },
  areaLabel: 'Quận 1, TP.HCM',
};

describe('CreatePostBodyDto Generic MVP', () => {
  it('rejects a numeric post.unit', async () => {
    const errors = await validate(
      plainToInstance(CreatePostBodyDto, {
        post: { ...common, postType: 'WANTED', unit: 12 },
      }),
    );
    expect(errors[0]?.children?.map((error) => error.property)).toContain(
      'unit',
    );
  });

  it.each(['OFFER', 'WANTED', 'CHARITY', 'CLASSIFIED', 'MERIT'])(
    'accepts Generic MVP post type %s',
    async (postType) => {
      const errors = await validate(
        plainToInstance(CreatePostBodyDto, {
          post: {
            ...common,
            postType,
            ...(postType === 'OFFER'
              ? { condition: 'USED', estimatedValue: 1_500_000 }
              : {}),
            // Tin rao vặt bắt buộc có giá và tình trạng món đồ.
            ...(postType === 'CLASSIFIED'
              ? {
                  price: 5_200_000,
                  condition: 'USED',
                  paymentMethods: ['CASH'],
                }
              : {}),
          },
        }),
      );

      expect(errors).toHaveLength(0);
    },
  );
});

describe('CreatePostBodyDto · phí ship và availableDay (16/11)', () => {
  const validateWanted = (extra: Record<string, unknown>) =>
    validate(
      plainToInstance(CreatePostBodyDto, {
        post: { ...common, postType: 'WANTED', ...extra },
      }),
    );

  it.each([{ availableDay: 1 }, { availableDay: 30 }, { shippingFee: 0 }])(
    'nhận %p',
    async (extra) => {
      expect(
        await validateWanted({ ...extra, deliveryMethod: 'GIVER_SHIPS' }),
      ).toHaveLength(0);
    },
  );

  it.each([
    { availableDay: 0 },
    { availableDay: 31 },
    { availableDay: 2.5 },
    { shippingFee: -1 },
    { shippingFee: 10_000_001 },
  ])('từ chối %p', async (extra) => {
    expect(await validateWanted(extra)).not.toHaveLength(0);
  });
});

describe('CreatePostBodyDto · chất lượng tối thiểu bài Muốn xin (2026-12-02)', () => {
  const validateWanted = (extra: Record<string, unknown>) =>
    validate(
      plainToInstance(CreatePostBodyDto, {
        post: { ...common, postType: 'WANTED', ...extra },
      }),
    );

  it.each(['NEW', 'LIKE_NEW', 'USED', null])(
    'nhận minimumCondition = %p',
    async (minimumCondition) => {
      expect(await validateWanted({ minimumCondition })).toHaveLength(0);
    },
  );

  it.each(['NOT_APPLICABLE', 'BROKEN', 42])(
    'từ chối minimumCondition = %p',
    async (minimumCondition) => {
      expect(await validateWanted({ minimumCondition })).not.toHaveLength(0);
    },
  );
});

describe('CreatePostBodyDto · phương thức thanh toán tin rao bán (14/12)', () => {
  const validateClassified = (extra: Record<string, unknown>) =>
    validate(
      plainToInstance(CreatePostBodyDto, {
        post: {
          ...common,
          postType: 'CLASSIFIED',
          price: 5_200_000,
          condition: 'USED',
          ...extra,
        },
      }),
    );
  const failedProps = (errors: Awaited<ReturnType<typeof validate>>) =>
    errors.flatMap((error) => error.children ?? []).map((e) => e.property);

  it('nhận tiền mặt, chuyển khoản hoặc cả hai', async () => {
    for (const paymentMethods of [
      ['CASH'],
      ['BANK_TRANSFER'],
      ['CASH', 'BANK_TRANSFER'],
    ])
      expect(await validateClassified({ paymentMethods })).toHaveLength(0);
  });

  it.each([
    ['thiếu', {}],
    ['mảng rỗng', { paymentMethods: [] }],
    ['giá trị lạ', { paymentMethods: ['MOMO'] }],
    ['không phải mảng', { paymentMethods: 'CASH' }],
  ])('từ chối khi %s', async (_label, extra) => {
    expect(failedProps(await validateClassified(extra))).toContain(
      'paymentMethods',
    );
  });
});
