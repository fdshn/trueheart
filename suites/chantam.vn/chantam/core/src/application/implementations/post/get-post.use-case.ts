import {
  IGetPostCommand,
  IGetPostResult,
  IGetPostUseCase,
} from '@/application/contracts/post';
import { isEditablePostStatus } from '@/domain/consts/post-edit-policy';
import { PostNotFoundException } from '@/domain/exceptions';
import { IConfig } from '@/domain/ports/config';
import {
  IContentReactionRepository,
  IGiftRequestRepository,
  IGiftTransactionRepository,
  IPostMediaRepository,
  IPostRepository,
  IUserRepository,
} from '@/domain/ports/repository';
import {
  ContentSubjectTypes,
  GiftPostStatuses,
  GiftRequestStatuses,
} from '@chantam.vn/chantam.core-lib/consts';
import {
  IGiftRequestDto,
  IPostAuthorDto,
  IPostContactInfoDto,
  IPostMyTransactionDto,
  PostDetailCta,
} from '@chantam.vn/chantam.core-lib/dto';
import {
  IGiftRequestEntity,
  IPostEntity,
  IUserEntity,
} from '@chantam.vn/chantam.core-lib/entities';
import { applyGeoJitter } from '@chantam/service.persistency-lib/geo';
import { Inject, Injectable } from '@nestjs/common';
import { toGiftRequestDto } from '../gift-request/gift-request.mapper';
import { postShareLinkOf } from '../shared/post-share-link';
import { toPublicAuthor } from '../shared/public-author';

@Injectable()
export class GetPostUseCase implements IGetPostUseCase {
  public constructor(
    @Inject(IPostRepository)
    private readonly postRepository: IPostRepository,
    @Inject(IPostMediaRepository)
    private readonly postMediaRepository: IPostMediaRepository,
    @Inject(IGiftRequestRepository)
    private readonly giftRequestRepository: IGiftRequestRepository,
    @Inject(IGiftTransactionRepository)
    private readonly giftTransactionRepository: IGiftTransactionRepository,
    @Inject(IUserRepository)
    private readonly userRepository: IUserRepository,
    @Inject(IContentReactionRepository)
    private readonly reactions: IContentReactionRepository,
    @Inject(IConfig)
    private readonly config: IConfig,
  ) {}

  public async handle(command: IGetPostCommand): Promise<IGetPostResult> {
    const post = await this.postRepository.findPublicByGlobalId(
      command.postId,
      command.currentUserId,
    );

    if (!post) throw new PostNotFoundException(command.postId);

    const isAuthor = command.currentUserId === post.authorId;

    // Số NGƯỜI đã xem (14/12): mỗi tài khoản một lần, không tính chủ bài, không tính khách
    // ẩn danh. Ghi SAU khi đã qua ngưỡng xem ở trên, nên bài người này không được xem thì
    // cũng không được đếm.
    if (command.currentUserId && !isAuthor) {
      const viewCount = await this.postRepository.recordView(
        post.globalId,
        command.currentUserId,
      );
      if (viewCount !== null) post.viewCount = viewCount;
    }

    // Hai bên trong lượt trao thấy toạ độ THẬT, dùng ĐÚNG ngưỡng đã mở cho thông tin
    // liên lạc ở dưới: `isReceiverOfPost` (giao dịch ACCEPTED/DELIVERING/COMPLETED).
    //
    // ## Vì sao không đặt một ngưỡng riêng cho toạ độ
    //
    // Hệ này ĐÃ trả `contactInfo.address` — địa chỉ dạng chứ — cho chính người nhận đó,
    // cùng số điện thoại. Nhưng pin trên bản đồ họ thấy vẫn lệch ~300 m, tức app đưa họ
    // số nhà rồi chỉ sai chỗ để đi tới. Hai ngưỡng khác nhau cho cùng một cặp người là một
    // sự tùy ý khó giải thích, và cái bị giữ lại lại đúng là cái họ cần để tìm đường.
    //
    // Đặc tả mục 1.3 nói "chỉ người đã được duyệt nhận mới biết địa chỉ chính xác".
    // Trước 01/10 câu đó chưa từng chạy cho toạ độ: đường canonical chỉ có ngoại lệ chủ
    // bài, còn đường legacy mang một tham số `canViewExactLocation` hardcode `false`.
    //
    // KHÔNG áp cho `/posts/nearby`, `/posts/map`, `/posts/:id/matches`: ở đó mọi bài đều
    // là bài của người khác, và một kênh quét không bao giờ được trả toạ độ thật.
    const isReceiver = command.currentUserId
      ? await this.giftTransactionRepository.isReceiverOfPost(
          post.globalId,
          command.currentUserId,
        )
      : false;
    const canSeeExactLocation = isAuthor || isReceiver;

    if (!canSeeExactLocation)
      post.location = applyGeoJitter(
        post.location,
        post.globalId,
        this.config.geo.jitterRadiusMeters,
      );

    const media = await this.postMediaRepository.listByPostId(post.globalId);

    const requestCounts = await this.giftRequestRepository.countActiveByPostIds(
      [post.globalId],
    );
    const myStatuses = command.currentUserId
      ? await this.giftRequestRepository.findStatusesByPostIdsAndRequester(
          [post.globalId],
          command.currentUserId,
        )
      : new Map<string, GiftRequestStatuses>();
    const myRequestStatus = myStatuses.get(post.globalId) ?? null;

    const process = await this.loadMyProcess(
      post,
      command.currentUserId,
      isAuthor,
    );

    // Chi tiết một bài: hỏi breakdown một lần là chấp nhận được. Bảng tin thì
    // không — đó là lý do nearby/me chỉ trả tổng số đếm.
    const summary = await this.reactions.summarize(
      {
        subjectType: ContentSubjectTypes.POST,
        subjectId: post.globalId,
      },
      command.currentUserId ?? null,
    );

    let author: IPostAuthorDto | null = null;
    let authorUser: IUserEntity | null = null;
    if (post.authorId) {
      authorUser = await this.userRepository.findOne({
        where: { globalId: post.authorId },
      });
      if (authorUser) {
        author = toPublicAuthor(authorUser);
      }
    }

    // Privacy: thông tin liên lạc chỉ tiết lộ cho chính người tặng hoặc người nhận đã
    // được chọn — giao dịch ACCEPTED/DELIVERING/COMPLETED, xem `isReceiverOfPost`.
    //
    // Dùng lại `canSeeExactLocation` đã tính ở trên thay vì gọi `isReceiverOfPost` lần hai:
    // một lượt đọc bài không nên hỏi cùng một câu hai lần, và quan trọng hơn: hai lần gọi
    // là hai cơ hội để hai ngưỡng trôi lệch nhau về sau.
    let contactInfo: IPostContactInfoDto | null = null;
    if (command.currentUserId && authorUser) {
      if (canSeeExactLocation) {
        contactInfo = {
          phone: authorUser.phone ?? null,
          address: (post.details?.address as string) || post.areaLabel || null,
        };
      }
    }

    return {
      canEdit:
        isAuthor &&
        isEditablePostStatus(post) &&
        (post.expiresAt === null || post.expiresAt > new Date()) &&
        !(await this.giftTransactionRepository.hasLiveForPost(post.globalId)),
      post,
      author,
      media: media
        .sort((first, second) => first.sortOrder - second.sortOrder)
        .map((item) => ({
          id: item.id,
          url: `${this.config.storage.publicBaseUrl.replace(/\/$/, '')}/${item.r2Key}`,
          sortOrder: item.sortOrder,
        })),
      isLocationApproximate: !canSeeExactLocation,
      requestCount: requestCounts.get(post.globalId) ?? 0,
      myRequestStatus,
      hasRequested: Boolean(myRequestStatus),
      totalQuantity: post.totalQuantity,
      remainingQuantity: post.remainingQuantity,
      ...process,
      contactInfo,
      reactionCount: post.reactionCount,
      commentCount: post.commentCount,
      shareCount: post.shareCount,
      viewCount: post.viewCount,
      myReaction: summary.myReaction,
      reactionBreakdown: summary.breakdown,
      share: postShareLinkOf(this.config.web.publicBaseUrl, post.shareCode),
    };
  }

  /**
   * Ba lớp trạng thái TÁCH RIÊNG cho người xem (12/11):
   *
   * - `post.status`: vòng đời chung của bài — không suy từ request của ai.
   * - request của TÔI: `myLatestRequest` (mới nhất, mọi trạng thái) và `myActiveRequest` (đang
   *   chờ, hoặc ACCEPTED khi lượt trao của nó còn chạy). Rút rồi gửi lại là request mới, nên
   *   request cũ không bao giờ bị đọc nhầm thành process hiện tại.
   * - lượt trao của TÔI: `myActiveTransaction` (process line) và `myTransactions` (lịch sử). KHÔNG
   *   có lượt trao của người khác — lộ ra là lộ ai đã nhận đồ.
   *
   * `cta` do backend tính để app không tự ghép ba lớp và lệch với luật ở đây.
   */
  private async loadMyProcess(
    post: IPostEntity,
    currentUserId: string | undefined,
    isAuthor: boolean,
  ): Promise<{
    myActiveRequest: IGiftRequestDto | null;
    myLatestRequest: IGiftRequestDto | null;
    myActiveTransaction: IPostMyTransactionDto | null;
    myTransactions: IPostMyTransactionDto[];
    canRequest: boolean;
    cta: PostDetailCta;
  }> {
    const acceptsRequests =
      post.status === GiftPostStatuses.PUBLISHED &&
      post.remainingQuantity > 0 &&
      (post.expiresAt === null || post.expiresAt.getTime() > Date.now());

    if (isAuthor)
      return {
        myActiveRequest: null,
        myLatestRequest: null,
        myActiveTransaction: null,
        myTransactions: [],
        canRequest: false,
        cta: 'OWNER',
      };

    const requests: IGiftRequestEntity[] = currentUserId
      ? await this.giftRequestRepository.listByPostAndRequester(
          post.globalId,
          currentUserId,
        )
      : [];
    const transactions = currentUserId
      ? await this.giftTransactionRepository.listForPostAndUser(
          post.globalId,
          currentUserId,
        )
      : [];

    const myTransactions: IPostMyTransactionDto[] = transactions.map(
      (deal) => ({
        transactionId: deal.globalId,
        requestId: deal.requestId ?? null,
        status: deal.status,
        quantity: deal.quantity,
        myRole: deal.giverId === currentUserId ? 'GIVER' : 'RECEIVER',
        acceptedAt: deal.acceptedAt,
        handedOverAt: deal.handedOverAt,
        completedAt: deal.completedAt,
        closedAt: deal.closedAt ?? null,
      }),
    );
    const myActiveTransaction =
      myTransactions.find(
        (deal) => deal.status === 'ACCEPTED' || deal.status === 'DELIVERING',
      ) ?? null;

    const open = requests.find(
      (request) =>
        request.status === GiftRequestStatuses.PENDING ||
        request.status === GiftRequestStatuses.STANDBY,
    );
    // ACCEPTED chỉ còn "đang hiệu lực" khi lượt trao của nó còn chạy. Nối theo `request_id`;
    // dữ liệu cũ không có thì lượt đang chạy thuộc request ACCEPTED mới nhất.
    const acceptedLive = myActiveTransaction
      ? (requests.find(
          (request) =>
            request.status === GiftRequestStatuses.ACCEPTED &&
            (myActiveTransaction.requestId === null ||
              request.globalId === myActiveTransaction.requestId),
        ) ?? null)
      : null;
    const active = open ?? acceptedLive;

    const canRequest = acceptsRequests && !open && !myActiveTransaction;

    let cta: PostDetailCta;
    if (myActiveTransaction) cta = 'TRANSACTION';
    else if (open?.status === GiftRequestStatuses.PENDING) cta = 'WAITING';
    else if (open?.status === GiftRequestStatuses.STANDBY) cta = 'STANDBY';
    else if (post.status === GiftPostStatuses.COMPLETED) cta = 'COMPLETED';
    else if (canRequest) cta = 'REQUEST';
    else cta = 'UNAVAILABLE';

    return {
      myActiveRequest: active ? toGiftRequestDto(active) : null,
      myLatestRequest: requests[0] ? toGiftRequestDto(requests[0]) : null,
      myActiveTransaction,
      myTransactions,
      canRequest,
      cta,
    };
  }
}
