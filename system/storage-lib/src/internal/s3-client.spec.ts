import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createS3Client } from './s3-client';

describe('createS3Client', () => {
  it('presigned PUT không mang checksum của body rỗng — R2 sẽ từ chối và trình duyệt báo CORS', async () => {
    const client = createS3Client({
      endpoint: 'https://account.r2.cloudflarestorage.com',
      region: 'auto',
      bucket: 'bucket',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      publicBaseUrl: 'https://media.example.com',
    });

    const url = new URL(
      await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: 'bucket',
          Key: 'users/u/a.jpg',
          ContentType: 'image/jpeg',
          ContentLength: 1234,
        }),
        { expiresIn: 300 },
      ),
    );

    expect(url.searchParams.has('x-amz-checksum-crc32')).toBe(false);
    expect(url.searchParams.has('x-amz-sdk-checksum-algorithm')).toBe(false);
  });
});
