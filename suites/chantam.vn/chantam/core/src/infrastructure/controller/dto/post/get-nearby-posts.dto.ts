import {
  GiftRequestStatuses,
  PublicDiscoveryPostTypes,
  ReactionKinds,
} from '@chantam.vn/chantam.core-lib/consts';
import {
  IGetNearbyPostsQueryDto,
  IGetNearbyPostsResponseDto,
  INearbyPostDto,
  IPostAuthorDto,
  IPostRequesterPreviewDto,
  IPublicPostMediaDto,
  NearbyRequesterPreviewLimit,
} from '@chantam.vn/chantam.core-lib/dto';
import { IPostEntity } from '@chantam.vn/chantam.core-lib/entities';
import {
  PaginationMetaDto,
  PaginationQueryDto,
} from '@chantam/service.common-lib/dto';
import {
  MaxSearchRadiusMeters,
  MinSearchRadiusMeters,
} from '@chantam/service.persistency-lib/geo';
import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { Mixin } from 'ts-mixer';
import { PostEntity } from '../../../entity/post.entity';
import { PostAuthorDto, PublicPostMediaDto } from './post.dto';

/** Query string gửi `?x=true`, nên phải tự đổi chuỗi sang boolean. */
const toBoolean = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

export class GetNearbyPostsQueryDto
  extends Mixin(PaginationQueryDto)
  implements IGetNearbyPostsQueryDto
{
  @ApiPropertyOptional({
    example: 10.7724,
    description:
      'Phải gửi cùng `lng`. Có cả hai thì lọc quanh toạ độ này (`originSource: REQUEST`). Bỏ trống thì KHÔNG lọc theo vị trí — muốn lọc quanh Vị trí mặc định thì gửi `useDefaultLocation=true`.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional({
    example: 106.698,
    description: 'Phải gửi cùng `lat`.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;

  @ApiPropertyOptional({
    minimum: MinSearchRadiusMeters,
    maximum: MaxSearchRadiusMeters,
    example: 5_000,
    description:
      'BẮT BUỘC khi có `lat`/`lng`. Với `useDefaultLocation=true` thì tuỳ chọn — bỏ trống là bán kính mặc định. ' +
      'Không có tâm (không toạ độ, không `useDefaultLocation`) thì không lọc gì và bị bỏ qua (`originSource: ALL`).',
  })
  // Kiểm khi có tâm từ toạ độ (lúc đó bắt buộc), hoặc khi client có gửi bán kính
  // (lúc đó phải hợp lệ). Không gửi bán kính và không có toạ độ thì không có gì để kiểm.
  @ValidateIf(
    (query: GetNearbyPostsQueryDto) =>
      query.lat !== undefined ||
      query.lng !== undefined ||
      query.radiusMeters !== undefined,
  )
  @Type(() => Number)
  @IsDefined()
  @IsInt()
  @Min(MinSearchRadiusMeters)
  @Max(MaxSearchRadiusMeters)
  radiusMeters?: number;

  @ApiPropertyOptional({
    enum: PublicDiscoveryPostTypes,
    description:
      'Bỏ trống thì trả MỌI loại bài. Trước 26/09 tham số này bắt buộc, nên client muốn một feed trộn phải gọi năm lần rồi tự ghép — mà mỗi lần phân trang riêng nên ghép xong thứ tự vô nghĩa.',
  })
  @IsOptional()
  @IsIn(PublicDiscoveryPostTypes)
  postType?: (typeof PublicDiscoveryPostTypes)[number];

  @ApiPropertyOptional({
    example: 'nồi cơm điện',
    minLength: 2,
    maxLength: 100,
    description:
      'Tìm trong tiêu đề và mô tả. KHÔNG phân biệt dấu: gõ "noi com dien" vẫn ra "Nồi cơm điện". Mọi từ phải cùng xuất hiện, và khớp theo TỪ trọn vẹn — "nồi cơ" không ra "nồi cơm". Luôn bị giới hạn trong bán kính đang xem.',
  })
  @IsOptional()
  @IsString()
  @Length(2, 100)
  keyword?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({
    example: true,
    description:
      'Chỉ bài Cần gấp / SOS. Bỏ trống thì feed trộn cả hai — `isSos=false` ' +
      'cũng là không lọc, không phải "chỉ bài không gấp".\n\n' +
      '`GET /posts/sos-urgent` là cùng truy vấn này với `isSos` ghim sẵn `true`.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isSos?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'YÊU CẦU lọc quanh Vị trí mặc định của người đang đăng nhập (`originSource: DEFAULT_LOCATION`). ' +
      'Server KHÔNG tự lấy Vị trí mặc định khi thiếu toạ độ — không gửi cờ này và không gửi `lat`/`lng` là trả toàn bộ (`ALL`). ' +
      'Bị bỏ qua khi đã có `lat`/`lng`. Khách chưa đăng nhập, hoặc chưa đặt Vị trí mặc định → `400 DISCOVERY_ORIGIN_UNAVAILABLE`.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  useDefaultLocation?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'Trả thêm bài ĐÃ TRAO XONG (`post.status = COMPLETED`), luôn xếp sau mọi bài còn nhận yêu cầu ' +
      '(trong từng nhóm vẫn gần → xa, hoặc mới → cũ khi không có toạ độ). ' +
      'Bỏ trống = `true`, trừ khi `isSos=true` thì mặc định `false`. Gửi `false` để chỉ lấy bài còn nhận yêu cầu.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeCompleted?: boolean;
}

/**
 * Query của `GET /posts/sos-urgent`.
 *
 * `OmitType` chứ không dùng thẳng `GetNearbyPostsQueryDto`: route đó ghim
 * `isSos = true`, nên để tham số `isSos` lộ ra Swagger là mô tả một tham số
 * server bỏ qua — client gửi `isSos=false` sẽ tưởng mình vừa tắt bộ lọc.
 */
export class GetSosUrgentPostsQueryDto extends OmitType(
  GetNearbyPostsQueryDto,
  // Màn cứu trợ chỉ có bài còn cần giúp — bài đã xong không bật lại được ở đây.
  ['isSos', 'includeCompleted'] as const,
) {}

export class PostRequesterPreviewDto implements IPostRequesterPreviewDto {
  @ApiProperty({ example: 'cu-si-minh' }) username: string;
  @ApiProperty({ type: String, nullable: true }) avatarUrl: string | null;
}

export class NearbyPostDto implements INearbyPostDto {
  @ApiProperty({ type: () => PostEntity })
  post: IPostEntity;

  @ApiProperty({
    example: 400,
    nullable: true,
    description:
      'Đã làm tròn theo bậc. `null` khi `originSource` là `ALL` — không có ' +
      'gốc toạ độ thì không có khoảng cách.',
  })
  distanceMeters: number | null;

  @ApiProperty({ example: true })
  isLocationApproximate: true;

  @ApiPropertyOptional({
    example: 3,
    description: 'Số lượng yêu cầu đang hoạt động',
  })
  requestCount?: number;

  @ApiPropertyOptional({
    type: () => [PostRequesterPreviewDto],
    maxItems: NearbyRequesterPreviewLimit,
    description:
      'Tối đa 5 người trong CÙNG tập mà `requestCount` đếm, người xin gần nhất trước. Chưa ai xin thì `[]`. Không có `userId` — mở hồ sơ bằng `GET /profile/:username`.',
  })
  requesters?: PostRequesterPreviewDto[];

  @ApiPropertyOptional({
    enum: GiftRequestStatuses,
    nullable: true,
    description: 'Trạng thái yêu cầu của người dùng hiện tại',
  })
  myRequestStatus?: GiftRequestStatuses | null;

  @ApiPropertyOptional({
    example: false,
    description: 'Người dùng hiện tại đã gửi yêu cầu chưa',
  })
  hasRequested?: boolean;

  @ApiProperty({
    type: [PublicPostMediaDto],
    description:
      'Ảnh của bài, sắp sẵn theo `sortOrder`. Rỗng khi bài chưa có ảnh — ' +
      'cùng hình dạng với `/posts/me` và `/posts/{postId}`.',
  })
  media: IPublicPostMediaDto[];

  @ApiProperty({
    type: () => PostAuthorDto,
    nullable: true,
    description:
      'Người đăng bài. KHÔNG bao giờ chứa `fullName`, `phone` hay `address` — ' +
      'đây là kênh công khai. `null` khi hàng user không còn tồn tại.',
  })
  author: IPostAuthorDto | null;

  @ApiProperty({ example: 12 }) reactionCount: number;
  @ApiProperty({ example: 3 }) commentCount: number;
  @ApiProperty({ example: 1 }) shareCount: number;
  @ApiProperty({
    example: 40,
    description:
      'Số người đã xem bài — mỗi tài khoản một lần, không tính chủ bài và khách ẩn danh',
  })
  viewCount: number;

  @ApiPropertyOptional({
    enum: ReactionKinds,
    nullable: true,
    description:
      'Cảm xúc của người gọi. `null` khi chưa bày tỏ hoặc chưa đăng nhập.',
  })
  myReaction: ReactionKinds | null;
}

export class GetNearbyPostsResponseDto implements IGetNearbyPostsResponseDto {
  @ApiProperty({ type: () => [NearbyPostDto] })
  posts: INearbyPostDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta: PaginationMetaDto;

  @ApiProperty({
    enum: ['REQUEST', 'DEFAULT_LOCATION', 'ALL'],
    description:
      'Gốc toạ độ đã dùng. `DEFAULT_LOCATION` nghĩa là client không gửi toạ ' +
      'độ và server đã lùi về Vị trí mặc định trong hồ sơ. `ALL` nghĩa là ' +
      'không có gốc nào nên server trả toàn bộ, mới nhất trước, và ' +
      '`distanceMeters` của mọi bài là `null`.',
  })
  originSource: 'REQUEST' | 'DEFAULT_LOCATION' | 'ALL';
}
