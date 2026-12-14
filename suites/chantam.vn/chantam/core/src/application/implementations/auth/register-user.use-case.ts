import {
  IRegisterUserCommand,
  IRegisterUserResult,
  IRegisterUserUseCase,
} from '@/application/contracts/auth';
import {
  ConsentDocumentNotFoundException,
  ConsentDocumentOutdatedException,
  ConsentRequiredException,
  UsernameTakenException,
} from '@/domain/exceptions';
import { IConfig } from '@/domain/ports/config';
import { IConsentRepository, IUserRepository } from '@/domain/ports/repository';
import { IRequestThrottle } from '@/domain/ports/security';
import { hashSignupFingerprint } from '@/infrastructure/security/signup-fingerprint';
import { IConsentChoiceDto } from '@chantam.vn/chantam.core-lib/dto';
import {
  ConsentPurpose,
  RequiredConsentPurposes,
} from '@chantam.vn/chantam.core-lib/models';
import { UserId } from '@chantam.vn/chantam.core-lib/values';
import { IPasswordService } from '@chantam/service.auth-lib';
import { ValidationFailedException } from '@chantam/service.common-lib/exception';
import { Inject, Injectable } from '@nestjs/common';
import { SessionIssuer } from './session-issuer';

@Injectable()
export class RegisterUserUseCase implements IRegisterUserUseCase {
  public constructor(
    @Inject(IUserRepository)
    private readonly userRepository: IUserRepository,
    @Inject(IPasswordService)
    private readonly passwordService: IPasswordService,
    private readonly sessionIssuer: SessionIssuer,
    @Inject(IRequestThrottle)
    private readonly requestThrottle: IRequestThrottle,
    @Inject(IConfig)
    private readonly config: IConfig,
    @Inject(IConsentRepository)
    private readonly consents: IConsentRepository,
  ) {}

  /**
   * Kiểm danh sách đồng ý TRƯỚC khi tạo gì cả, trả về các mục đã đồng ý.
   *
   * Không có cách hợp pháp nào tạo tài khoản mà thiếu đồng ý bắt buộc, nên app cũ không gửi
   * `consents` thì đăng ký thất bại — chủ ý, xem spec §6.3. Repository còn kiểm lại văn bản
   * vẫn đang công bố NGAY TRONG transaction tạo tài khoản: công bố bản mới chen vào giữa hai
   * bước thì cả tài khoản rollback.
   */
  private async resolveConsents(
    choices: readonly IConsentChoiceDto[] | undefined,
  ): Promise<{ documentId: string; purpose: ConsentPurpose }[]> {
    const published = await this.consents.findPublished();
    const granted: { documentId: string; purpose: ConsentPurpose }[] = [];
    const seen = new Set<ConsentPurpose>();

    for (const choice of choices ?? []) {
      const current = published.find(
        (doc) => doc.documentId === choice.documentId,
      );
      if (!current) {
        if (await this.consents.findDocument(choice.documentId))
          throw new ConsentDocumentOutdatedException();
        throw new ConsentDocumentNotFoundException();
      }
      if (seen.has(current.purpose))
        throw new ValidationFailedException([
          'consents: mỗi mục đích chỉ gửi một lần',
        ]);
      seen.add(current.purpose);
      if (choice.granted)
        granted.push({
          documentId: current.documentId,
          purpose: current.purpose,
        });
    }

    const missing = RequiredConsentPurposes.filter(
      (purpose) => !granted.some((consent) => consent.purpose === purpose),
    );
    if (missing.length > 0) throw new ConsentRequiredException();
    return granted;
  }

  public async handle(
    command: IRegisterUserCommand,
  ): Promise<IRegisterUserResult> {
    const { registration } = command;
    const username = registration.username.trim();

    // `inviteCode` (tên cũ, app đang dùng) và `groupInviteToken` (tên SRS 3.7A) là
    // MỘT trường. Hai giá trị khác nhau thì không đoán người dùng định vào nhóm nào.
    const [legacyCode, srsCode] = [
      registration.inviteCode,
      registration.groupInviteToken,
    ].map((code) => code?.trim().toUpperCase() || undefined);
    if (legacyCode && srsCode && legacyCode !== srsCode)
      throw new ValidationFailedException([
        'inviteCode và groupInviteToken là cùng một mã mời — gửi một trong hai',
      ]);
    const groupInviteCode = legacyCode ?? srsCode;

    const consents = await this.resolveConsents(registration.consents);

    // Trần theo nguồn gọi. Tài khoản mới ĐẺ RA ĐIỂM qua referral và affiliate,
    // nên tạo hàng loạt không chỉ là rác mà là một đường gian lận.
    await this.requestThrottle.assertWithinLimit({
      bucket: 'register-ip',
      key: command.clientIp,
      limit: this.config.auth.maxRegistrationsPerIp,
    });

    if (await this.userRepository.isUsernameTaken(username))
      throw new UsernameTakenException(username);

    const globalId = UserId.create(username).toString();

    const created = await this.userRepository.createWithReferral({
      globalId,
      username,
      passwordHash: await this.passwordService.hash(registration.password),
      referralCode: registration.referralCode,
      // Referral và mã mời nhóm kiểm ĐỘC LẬP: referral sai thì vẫn đăng ký (không
      // để lộ mã nào có thật), mã mời sai thì không — xem repository.
      groupInviteCode,
      consents,
      // Dấu vết đăng ký, ghi cùng lúc tạo quan hệ giới thiệu. Trigger coi hai cột
      // này là bất biến, nên đây là lần duy nhất ghi được.
      //
      // `deviceId` do client tự sinh nên nó là tín hiệu YẾU: ai muốn lách thì đổi
      // mỗi lần. Giữ vì phần lớn người tạo tài khoản hàng loạt không lách — và một
      // tín hiệu yếu vẫn hơn không có tín hiệu nào, miễn là không ai tự động khoá
      // tài khoản dựa vào nó.
      signupIpHash: hashSignupFingerprint(
        'IP',
        command.clientIp,
        this.config.security.phoneHashPepper,
      ),
      signupDeviceHash: hashSignupFingerprint(
        'DEVICE',
        registration.deviceId,
        this.config.security.phoneHashPepper,
      ),
    });
    if (!created.user) throw new UsernameTakenException(username);

    // Đếm khi TẠO ĐƯỢC, không đếm lần gõ hỏng form: thứ cần giới hạn là số tài
    // khoản sinh ra, không phải số lần người ta gõ sai mật khẩu xác nhận.
    await this.requestThrottle.registerHit({
      bucket: 'register-ip',
      key: command.clientIp,
      windowSeconds: this.config.auth.registrationWindowSeconds,
    });

    // Đăng ký xong tự đăng nhập luôn (F01).
    return this.sessionIssuer.issue(
      created.user,
      registration.deviceId,
      registration.fcmToken,
    );
  }
}
