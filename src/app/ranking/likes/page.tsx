import Link from 'next/link';
import PCShell from '@/components/PCShell';
import { MonthlyLikesList } from '@/components/MonthlyLikes';
import { SITE_NAME, SITE_URL } from '@/lib/constants';

export const metadata = {
  title: `月間いいねランキング | ${SITE_NAME}`,
  alternates: { canonical: `${SITE_URL}/ranking/likes` },
};

export default async function LikesRankingPage(props: { searchParams: Promise<{ month?: string }> }) {
  const searchParams = await props.searchParams;
  return (
    <PCShell className="pb-32 pt-5">
      <main className="space-y-4 text-[#4F3828]">
        <header className="space-y-2">
          <h1 className="text-xl font-extrabold sm:text-2xl">月間いいねランキング</h1>
          <p className="text-sm leading-relaxed">その月にほかの人から届いたいいねが多い順に、公開写真を最大30件紹介します。同数は同順位で、最後にいいねが届いた順に並べます。</p>
          <p className="text-xs">日本時間で集計し、1回の訪問につき代表写真を1枚表示します。</p>
        </header>
        <MonthlyLikesList initialMonth={searchParams.month === 'last' ? 'last' : 'this'} />
        <Link className="inline-block font-bold text-[#7B63A8] underline" href="/ranking">月間新規訪問ランキングを見る</Link>
      </main>
    </PCShell>
  );
}
