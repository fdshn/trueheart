import { IRegisterDto } from '@chantam.vn/chantam.core-lib/dto';

describe('RegisterDto referral', () => {
  it('allows an optional opaque referral code only at registration', () => {
    const registration: IRegisterDto = {
      username: 'new-member',
      password: 'Password123',
      confirmPassword: 'Password123',
      deviceId: 'device-1',
      referralCode: 'AB12CD34EF',
      consents: [
        { documentId: '00000000-0000-4000-8000-000000000001', granted: true },
      ],
    };

    expect(registration.referralCode).toBe('AB12CD34EF');
  });
});
