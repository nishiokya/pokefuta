import { permanentRedirect } from 'next/navigation';

type PageProps = {
  params: Promise<{
    photoId: string;
  }>;
};

export const dynamic = 'force-dynamic';

export default async function LegacySharedPhotoPage(props: PageProps) {
  const params = await props.params;
  permanentRedirect(`/p/${params.photoId}`);
}
