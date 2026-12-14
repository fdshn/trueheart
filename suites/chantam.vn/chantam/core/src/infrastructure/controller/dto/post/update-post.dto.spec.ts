import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePostDto } from './update-post.dto';

describe('UpdatePostDto', () => {
  it('accepts expanded fields and explicit delivery clearing', async () => {
    const dto = plainToInstance(UpdatePostDto, {
      categoryId: '30000000-0000-4000-8000-000000000001',
      totalQuantity: 3,
      isSos: false,
      deliveryMethod: null,
      shipPayer: null,
      shippingFee: null,
      price: 10000,
      negotiable: true,
      condition: 'USED',
      location: { lat: 21, lng: 105 },
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it.each([
    'title',
    'description',
    'categoryId',
    'totalQuantity',
    'isSos',
    'price',
    'negotiable',
    'condition',
    'location',
  ])('rejects null for %s rather than bypassing validation', async (field) => {
    expect(
      await validate(plainToInstance(UpdatePostDto, { [field]: null })),
    ).not.toHaveLength(0);
  });

  it.each([
    { totalQuantity: 0 },
    { totalQuantity: 1.5 },
    { deliveryMethod: 'OTHER' },
    { price: -1 },
    { requirements: 'x'.repeat(501) },
    { requirements: 42 },
    { shippingFee: -1 },
    { shippingFee: 10_000_001 },
    { shippingFee: 1.5 },
  ])('rejects invalid values %p', async (input) => {
    expect(
      await validate(plainToInstance(UpdatePostDto, input)),
    ).not.toHaveLength(0);
  });

  it('accepts requirements up to 500 characters and null to clear', async () => {
    for (const requirements of ['x'.repeat(500), null])
      expect(
        await validate(plainToInstance(UpdatePostDto, { requirements })),
      ).toHaveLength(0);
  });

  it.each(['NEW', 'LIKE_NEW', 'USED', null])(
    'nhận minimumCondition = %p (null = xoá)',
    async (minimumCondition) => {
      expect(
        await validate(plainToInstance(UpdatePostDto, { minimumCondition })),
      ).toHaveLength(0);
    },
  );

  it.each(['NOT_APPLICABLE', 'BROKEN', 42])(
    'từ chối minimumCondition = %p',
    async (minimumCondition) => {
      expect(
        await validate(plainToInstance(UpdatePostDto, { minimumCondition })),
      ).not.toHaveLength(0);
    },
  );
});

describe('UpdatePostDto · phương thức thanh toán (14/12)', () => {
  it('nhận danh sách hợp lệ', async () => {
    const dto = plainToInstance(UpdatePostDto, {
      paymentMethods: ['BANK_TRANSFER', 'CASH'],
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it.each([[[]], [['MOMO']], [null]])('từ chối %p', async (paymentMethods) => {
    const dto = plainToInstance(UpdatePostDto, { paymentMethods });
    expect((await validate(dto)).map((error) => error.property)).toContain(
      'paymentMethods',
    );
  });
});
