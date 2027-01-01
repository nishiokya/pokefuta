import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { PUBLIC_IMAGE_CACHE_CONTROL, PUBLIC_IMAGE_PREFIX, type PublicImageDeps } from '../public-image-sync';

type Env = Record<string, string | undefined>;
// 1回の通信（再試行を含む）の上限。route.ts の時間の見積もりと揃える
export const PUBLIC_IMAGE_IO_TIMEOUT_MS = 5000;

/**
 * 公開バケットの読み書き。鍵は原本バケットと分ける（公開側の鍵では原本に届かない）。
 * 設定が足りなければ null（機能は止まったまま）。
 */
export function createPublicImageStore(env: Env = process.env): Pick<PublicImageDeps, 'read' | 'put' | 'remove' | 'list'> | null {
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env;
  const sourceBucket = env.R2_BUCKET ?? 'image';
  const publicBucket = env.R2_PUBLIC_IMAGES_BUCKET;
  const publicId = env.R2_PUBLIC_IMAGES_ACCESS_KEY_ID;
  const publicSecret = env.R2_PUBLIC_IMAGES_SECRET_ACCESS_KEY;
  if (!R2_ENDPOINT || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !publicBucket || !publicId || !publicSecret) return null;
  if (publicBucket === sourceBucket) throw new Error('public image bucket must differ from the original bucket');

  const client = (accessKeyId: string, secretAccessKey: string) =>
    new S3Client({ region: 'auto', endpoint: R2_ENDPOINT, maxAttempts: 2, credentials: { accessKeyId, secretAccessKey } });
  const source = client(R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY);
  const target = client(publicId, publicSecret);
  const opts = () => ({ abortSignal: AbortSignal.timeout(PUBLIC_IMAGE_IO_TIMEOUT_MS) });
  // 同じバケットの manhole/image/ は図鑑のデプロイが管理している。u/ の外には触らない
  const guard = (key: string) => {
    if (!key.startsWith(PUBLIC_IMAGE_PREFIX)) throw new Error('key outside the public image prefix');
    return key;
  };

  return {
    async read(key) {
      try {
        const res = await source.send(new GetObjectCommand({ Bucket: sourceBucket, Key: key }), opts());
        return Buffer.from(await res.Body!.transformToByteArray());
      } catch (error: any) {
        if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    async put(key, body) {
      await target.send(new PutObjectCommand({
        Bucket: publicBucket, Key: guard(key), Body: body,
        ContentType: 'image/webp', CacheControl: PUBLIC_IMAGE_CACHE_CONTROL,
      }), opts());
    },
    async remove(keys) {
      const res = await target.send(new DeleteObjectsCommand({
        Bucket: publicBucket, Delete: { Objects: keys.map(key => ({ Key: guard(key) })) },
      }), opts());
      const failed = new Set((res.Errors ?? []).map(e => e.Key));
      if (failed.size > 0) console.error('public image delete failed:', failed.size);
      return keys.filter(key => !failed.has(key));
    },
    async list(prefix, token) {
      const res = await target.send(new ListObjectsV2Command({
        Bucket: publicBucket, Prefix: guard(prefix), ContinuationToken: token,
      }), opts());
      return { keys: (res.Contents ?? []).map(o => o.Key!), next: res.IsTruncated ? res.NextContinuationToken : undefined };
    },
  };
}
