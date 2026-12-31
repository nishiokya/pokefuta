import { permanentRedirect } from 'next/navigation';

type PageProps = {
  params: Promise<{
    userId: string;
  }>;
};

export const dynamic = 'force-dynamic';

export default async function UserPrefecturesPage(props: PageProps) {
  const params = await props.params;
  permanentRedirect(`/users/${encodeURIComponent(params.userId)}`);
}
