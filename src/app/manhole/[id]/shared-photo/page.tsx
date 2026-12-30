import { buildDetailMetadata } from '../PublicManholeDetail';

export { default } from '../PublicManholeDetail';

// 写真の公開状態は共有カードを取得した時点で判定する。
export const dynamic = 'force-dynamic';

export async function generateMetadata(
  props: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ photo?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const photo = searchParams.photo;
  return buildDetailMetadata(params.id, typeof photo === 'string' ? photo : undefined);
}
