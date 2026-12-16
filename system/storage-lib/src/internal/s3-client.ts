import { S3Client } from '@aws-sdk/client-s3';
import { IStorageModuleOptions } from './storage-options';

/**
 * S3 client cho MinIO (dev/CI) và Cloudflare R2 (staging/production).
 *
 * `requestChecksumCalculation: 'WHEN_REQUIRED'` là BẮT BUỘC. Từ `@aws-sdk/client-s3` 3.729,
 * SDK mặc định tính checksum cho mọi request và nhét `x-amz-checksum-crc32` vào presigned
 * URL — nhưng lúc presign chưa có body, nên đó là CRC32 của body RỖNG (`AAAAAA==`). Trình
 * duyệt PUT tệp thật lên thì checksum lệch, R2 trả lỗi, và response lỗi không mang header
 * CORS — trên trình duyệt nó hiện thành "bị CORS", không phải lỗi checksum. Cloudflare ghi
 * rõ cấu hình này trong tài liệu R2 cho SDK v3.
 */
export function createS3Client(config: IStorageModuleOptions): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}
