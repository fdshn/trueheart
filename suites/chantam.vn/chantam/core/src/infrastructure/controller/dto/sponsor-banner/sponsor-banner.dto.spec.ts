import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  PatchSponsorBannerDto,
  WriteSponsorBannerDto,
} from './sponsor-banner.dto';

const CampaignId = '0b6f0000-0000-4000-8000-0000000000c1';

async function failedFields(
  cls: new () => object,
  body: Record<string, unknown>,
): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, body));
  return errors.map((error) => error.property).sort();
}

const base = {
  title: 'Chung tay áo ấm',
  imageUrl: 'https://cdn.chantam.vn/a.jpg',
  placement: 'HOME_INLINE',
  startsAt: '2026-12-10T00:00:00.000Z',
  endsAt: '2026-12-20T00:00:00.000Z',
};

describe('WriteSponsorBannerDto — chọn chiến dịch (08/12)', () => {
  it('có campaignId thì được bỏ trống targetUrl và partnerName', async () => {
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...base,
        campaignId: CampaignId,
      }),
    ).toEqual([]);
  });

  it('không có campaignId thì targetUrl và partnerName vẫn bắt buộc', async () => {
    expect(await failedFields(WriteSponsorBannerDto, base)).toEqual([
      'partnerName',
      'targetUrl',
    ]);
  });

  it('có campaignId mà gửi targetUrl rỗng vẫn bị kiểm', async () => {
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...base,
        campaignId: CampaignId,
        targetUrl: '',
      }),
    ).toEqual(['targetUrl']);
  });

  it('campaignId phải là uuid', async () => {
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...base,
        partnerName: 'A',
        targetUrl: 'https://a.vn',
        campaignId: 'ao-am',
      }),
    ).toEqual(['campaignId']);
  });
});

describe('PatchSponsorBannerDto — campaignId', () => {
  it.each([[CampaignId], [null]])('nhận %p', async (campaignId) => {
    expect(await failedFields(PatchSponsorBannerDto, { campaignId })).toEqual(
      [],
    );
  });

  it('từ chối chuỗi không phải uuid', async () => {
    expect(
      await failedFields(PatchSponsorBannerDto, { campaignId: 'x' }),
    ).toEqual(['campaignId']);
  });
});

describe('Banner nhiều ảnh + video (15/12)', () => {
  const withMedia = {
    ...base,
    partnerName: 'An Lạc',
    targetUrl: 'https://anlac.vn',
  };
  const A = 'https://cdn.chantam.vn/a.jpg';
  const B = 'https://cdn.chantam.vn/b.jpg';

  it('tạo chỉ với imageUrls + videoUrl, không imageUrl', async () => {
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...withMedia,
        imageUrl: undefined,
        imageUrls: [A, B],
        videoUrl: 'https://cdn.chantam.vn/v.mp4',
      }),
    ).toEqual([]);
  });

  it('tạo gửi videoUrl: null được (không có video)', async () => {
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...withMedia,
        videoUrl: null,
      }),
    ).toEqual([]);
  });

  it('imageUrls phải là mảng chuỗi tối đa 2 phần tử', async () => {
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...withMedia,
        imageUrls: [A, B, 'https://cdn.chantam.vn/c.jpg'],
      }),
    ).toEqual(['imageUrls']);
    expect(
      await failedFields(WriteSponsorBannerDto, {
        ...withMedia,
        imageUrls: [42],
      }),
    ).toEqual(['imageUrls']);
  });

  it('sửa: imageUrls null bị chặn, videoUrl null = gỡ video', async () => {
    expect(
      await failedFields(PatchSponsorBannerDto, { imageUrls: null }),
    ).toEqual(['imageUrls']);
    expect(
      await failedFields(PatchSponsorBannerDto, { videoUrl: null }),
    ).toEqual([]);
    expect(
      await failedFields(PatchSponsorBannerDto, { imageUrls: [A] }),
    ).toEqual([]);
  });
});
