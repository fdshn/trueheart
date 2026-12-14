import {
  IAdminConfigRepository,
  IAdminUserRepository,
  IAffiliateRepository,
  IAttributionRepository,
  IBlogRepository,
  IBulkNotifyAudienceRepository,
  ICategoryRepository,
  ICharityAppealRepository,
  ICharityCampaignRepository,
  ICharityChangeRequestRepository,
  ICharityEngagementRepository,
  ICharityEventRepository,
  ICharityMoneyPledgeRepository,
  ICharityOperationsRepository,
  ICharityParticipationRepository,
  ICharityPointsRepository,
  ICharityProjectRepository,
  ICharitySummaryRepository,
  IChatRepository,
  ICheckInRepository,
  IConsentRepository,
  IContentCommentRepository,
  IContentReactionRepository,
  IContentShareRepository,
  IDharmaLeaderboardRepository,
  IDharmaRepository,
  IEntitlementRepository,
  IGiftRequestRepository,
  IGiftTransactionRepository,
  IGroupRepository,
  IHomeCampaignRepository,
  ILeaderboardRepository,
  ILunarHolidayRepository,
  IMediaAssetRepository,
  IMeritRepository,
  INotificationBroadcastRepository,
  INotificationChannelRepository,
  INotificationRepository,
  INotificationTemplateRepository,
  IOnboardingTaskRepository,
  IPointFeedRepository,
  IPointLedgerRepository,
  IPostMediaRepository,
  IPostRepository,
  IRankRepository,
  IRecipientSelectionAuditRepository,
  IReferralRepository,
  IReportRepository,
  ISponsorBannerRepository,
  ISystemLogRepository,
  ITransactionReviewRepository,
  IUserBlockRepository,
  IUserOnboardingTaskCompletionRepository,
  IUserRepository,
  IUserSessionRepository,
  IVerifiedPhoneRepository,
} from '@/domain/ports/repository';
import { Global, Module } from '@nestjs/common';
import { AdminBootstrapService } from './admin-bootstrap.service';
import { AdminConfigRepository } from './admin-config.repository';
import { AdminDashboardRepository } from './admin-dashboard.repository';
import { AdminUserRepository } from './admin-user.repository';
import { AffiliateRepository } from './affiliate.repository';
import { AttributionRepository } from './attribution.repository';
import { BlogRepository } from './blog.repository';
import { CategoryRepository } from './category.repository';
import { CharityAppealRepository } from './charity-appeal.repository';
import { CharityCampaignRepository } from './charity-campaign.repository';
import { CharityChangeRequestRepository } from './charity-change-request.repository';
import { CharityEngagementRepository } from './charity-engagement.repository';
import { CharityEventRepository } from './charity-event.repository';
import { CharityMoneyPledgeRepository } from './charity-money-pledge.repository';
import { CharityOperationsRepository } from './charity-operations.repository';
import { CharityParticipationRepository } from './charity-participation.repository';
import { CharityPointsRepository } from './charity-points.repository';
import { CharityProjectRepository } from './charity-project.repository';
import { CharitySummaryRepository } from './charity-summary.repository';
import { ChatRepository } from './chat.repository';
import { CheckInRepository } from './check-in.repository';
import { ConsentRepository } from './consent.repository';
import { ContentCommentRepository } from './content-comment.repository';
import { ContentReactionRepository } from './content-reaction.repository';
import { ContentShareRepository } from './content-share.repository';
import { DharmaLeaderboardRepository } from './dharma-leaderboard.repository';
import { DharmaRepository } from './dharma.repository';
import { EntitlementRepository } from './entitlement.repository';
import { GiftRequestRepository } from './gift-request.repository';
import { GiftTransactionRepository } from './gift-transaction.repository';
import { GroupRepository } from './group.repository';
import { HomeCampaignRepository } from './home-campaign.repository';
import { LeaderboardRepository } from './leaderboard.repository';
import {
  BulkNotifyAudienceRepository,
  LunarHolidayRepository,
} from './lunar-holiday.repository';
import { MediaAssetRepository } from './media-asset.repository';
import { MeritRepository } from './merit.repository';
import { NotificationBroadcastRepository } from './notification-broadcast.repository';
import { NotificationChannelRepository } from './notification-channel.repository';
import { NotificationTemplateRepository } from './notification-template.repository';
import { NotificationRepository } from './notification.repository';
import { OnboardingTaskRepository } from './onboarding-task.repository';
import { PointFeedRepository } from './point-feed.repository';
import { PointLedgerRepository } from './point-ledger.repository';
import { PostMediaRepository } from './post-media.repository';
import { PostRepository } from './post.repository';
import { RankRepository } from './rank.repository';
import { RecipientSelectionAuditRepository } from './recipient-selection-audit.repository';
import { ReferralRepository } from './referral.repository';
import { ReportRepository } from './report.repository';
import { SponsorBannerRepository } from './sponsor-banner.repository';
import { SystemLogRepository } from './system-log.repository';
import { TransactionReviewRepository } from './transaction-review.repository';
import { UserBlockRepository } from './user-block.repository';
import { UserOnboardingTaskCompletionRepository } from './user-onboarding-task-completion.repository';
import { UserSessionRepository } from './user-session.repository';
import { UserRepository } from './user.repository';
import { VerifiedPhoneRepository } from './verified-phone.repository';

/**
 * Repository có truy vấn tuỳ biến thì khai báo class riêng như dưới đây.
 * Repository chỉ dùng CRUD chuẩn thì dùng `Repositories.create([...])` của
 * `persistency-lib` cho gọn.
 */
@Global()
@Module({
  providers: [
    AdminBootstrapService,
    { provide: ICategoryRepository, useClass: CategoryRepository },
    { provide: IChatRepository, useClass: ChatRepository },
    { provide: INotificationRepository, useClass: NotificationRepository },
    {
      provide: INotificationTemplateRepository,
      useClass: NotificationTemplateRepository,
    },
    { provide: IAdminConfigRepository, useClass: AdminConfigRepository },
    { provide: IAttributionRepository, useClass: AttributionRepository },
    { provide: IAdminUserRepository, useClass: AdminUserRepository },
    // Lớp cụ thể, không qua token: nó không có cài đặt thay thế nào và cũng không
    // cần — dựng một token chỉ để có đúng một cài đặt là thêm một lớp gián tiếp
    // không trả lại gì.
    AdminDashboardRepository,
    { provide: IEntitlementRepository, useClass: EntitlementRepository },
    { provide: IBlogRepository, useClass: BlogRepository },
    {
      provide: ICharityCampaignRepository,
      useClass: CharityCampaignRepository,
    },
    { provide: ICharityProjectRepository, useClass: CharityProjectRepository },
    {
      provide: ICharityEngagementRepository,
      useClass: CharityEngagementRepository,
    },
    { provide: ICharityEventRepository, useClass: CharityEventRepository },
    { provide: ICharitySummaryRepository, useClass: CharitySummaryRepository },
    {
      provide: ICharityChangeRequestRepository,
      useClass: CharityChangeRequestRepository,
    },
    {
      provide: ICharityOperationsRepository,
      useClass: CharityOperationsRepository,
    },
    {
      provide: ICharityParticipationRepository,
      useClass: CharityParticipationRepository,
    },
    { provide: ICharityPointsRepository, useClass: CharityPointsRepository },
    {
      provide: ICharityMoneyPledgeRepository,
      useClass: CharityMoneyPledgeRepository,
    },
    { provide: ICharityAppealRepository, useClass: CharityAppealRepository },
    {
      provide: ISponsorBannerRepository,
      useClass: SponsorBannerRepository,
    },
    { provide: IConsentRepository, useClass: ConsentRepository },
    { provide: IMeritRepository, useClass: MeritRepository },
    { provide: IDharmaRepository, useClass: DharmaRepository },
    {
      provide: IDharmaLeaderboardRepository,
      useClass: DharmaLeaderboardRepository,
    },
    {
      provide: IRecipientSelectionAuditRepository,
      useClass: RecipientSelectionAuditRepository,
    },
    { provide: IUserBlockRepository, useClass: UserBlockRepository },
    { provide: ILeaderboardRepository, useClass: LeaderboardRepository },
    {
      provide: ILunarHolidayRepository,
      useClass: LunarHolidayRepository,
    },
    {
      provide: IBulkNotifyAudienceRepository,
      useClass: BulkNotifyAudienceRepository,
    },
    {
      provide: IMediaAssetRepository,
      useClass: MediaAssetRepository,
    },
    {
      provide: INotificationBroadcastRepository,
      useClass: NotificationBroadcastRepository,
    },
    {
      provide: IHomeCampaignRepository,
      useClass: HomeCampaignRepository,
    },
    {
      provide: IContentCommentRepository,
      useClass: ContentCommentRepository,
    },
    {
      provide: IContentReactionRepository,
      useClass: ContentReactionRepository,
    },
    {
      provide: IContentShareRepository,
      useClass: ContentShareRepository,
    },
    { provide: IGiftRequestRepository, useClass: GiftRequestRepository },
    { provide: ICheckInRepository, useClass: CheckInRepository },
    { provide: IAffiliateRepository, useClass: AffiliateRepository },
    {
      provide: IGiftTransactionRepository,
      useClass: GiftTransactionRepository,
    },
    {
      provide: INotificationChannelRepository,
      useClass: NotificationChannelRepository,
    },
    { provide: IOnboardingTaskRepository, useClass: OnboardingTaskRepository },
    { provide: IPointLedgerRepository, useClass: PointLedgerRepository },
    { provide: IPointFeedRepository, useClass: PointFeedRepository },
    { provide: IReferralRepository, useClass: ReferralRepository },
    { provide: IGroupRepository, useClass: GroupRepository },
    { provide: IReportRepository, useClass: ReportRepository },
    { provide: ISystemLogRepository, useClass: SystemLogRepository },
    {
      provide: ITransactionReviewRepository,
      useClass: TransactionReviewRepository,
    },
    { provide: IRankRepository, useClass: RankRepository },
    { provide: IPostRepository, useClass: PostRepository },
    { provide: IPostMediaRepository, useClass: PostMediaRepository },
    { provide: IUserRepository, useClass: UserRepository },
    {
      provide: IVerifiedPhoneRepository,
      useClass: VerifiedPhoneRepository,
    },
    {
      provide: IUserOnboardingTaskCompletionRepository,
      useClass: UserOnboardingTaskCompletionRepository,
    },
    { provide: IUserSessionRepository, useClass: UserSessionRepository },
  ],
  exports: [
    IAffiliateRepository,
    ICheckInRepository,
    AdminDashboardRepository,
    ICategoryRepository,
    IChatRepository,
    INotificationRepository,
    INotificationTemplateRepository,
    IAdminConfigRepository,
    IAttributionRepository,
    IAdminUserRepository,
    IEntitlementRepository,
    IBlogRepository,
    ICharityCampaignRepository,
    ICharityProjectRepository,
    ICharityEngagementRepository,
    ICharityEventRepository,
    ICharityMoneyPledgeRepository,
    ICharitySummaryRepository,
    ICharityChangeRequestRepository,
    ICharityOperationsRepository,
    ICharityParticipationRepository,
    ICharityPointsRepository,
    ICharityAppealRepository,
    ISponsorBannerRepository,
    IConsentRepository,
    IMeritRepository,
    IDharmaRepository,
    IDharmaLeaderboardRepository,
    IRecipientSelectionAuditRepository,
    IUserBlockRepository,
    ILeaderboardRepository,
    IHomeCampaignRepository,
    IBulkNotifyAudienceRepository,
    ILunarHolidayRepository,
    IMediaAssetRepository,
    INotificationBroadcastRepository,
    IContentCommentRepository,
    IContentReactionRepository,
    IContentShareRepository,
    IGiftRequestRepository,
    IGiftTransactionRepository,
    INotificationChannelRepository,
    IOnboardingTaskRepository,
    IPointLedgerRepository,
    IPointFeedRepository,
    IReferralRepository,
    IReportRepository,
    ISystemLogRepository,
    ITransactionReviewRepository,
    IRankRepository,
    IPostRepository,
    IPostMediaRepository,
    IUserRepository,
    IVerifiedPhoneRepository,
    IUserOnboardingTaskCompletionRepository,
    IUserSessionRepository,
    IGroupRepository,
  ],
})
export class RepositoryModule {}
