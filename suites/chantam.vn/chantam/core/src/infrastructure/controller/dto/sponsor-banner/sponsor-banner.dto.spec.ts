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
