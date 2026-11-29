import { MetadataRoute } from 'next';

const baseUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://pokefuta.com'
).replace(/\/$/, '');

const commonDisallow = [
  '/api/',           // APIエンドポイント
  '/login',          // 認証ページ
  '/upload',         // アップロードページ（認証が必要）
  '/visits',         // 個人の訪問記録（認証が必要）
];

// AI の学習用クローラーには写真の個別ページ（/p/）を読ませない。
// 2026-11-23 17:30〜18:30 JST に GPTBot と ClaudeBot が /p/ を約6,000回（2,518ページ）読み、
// 1ページあたり Supabase へ4〜5本のリクエストが出て Egress が跳ねた。
// robots.txt では UA ごとのグループがあると '*' のグループは使われないので、共通の禁止もここに並べる。
// 検索用の OAI-SearchBot・Claude-SearchBot、ユーザー操作の ChatGPT-User・Claude-User は対象外。
// 2026-11-25・28 の Amplify アクセスログでは Amazonbot がサーバーまで届いたリクエストの大半が /p/ だった
// （2日で約1,900回）ので同じ扱いにする。
const aiTrainingCrawlers = ['GPTBot', 'ClaudeBot', 'Amazonbot', 'CCBot', 'meta-externalagent'];

// サイトへの来訪を生まないクローラーは全体を読ませない。
// SEO 分析・ソーシャル監視・学習データ収集のボットで、どれも参照元としての来訪が無い。
// 2026-11-25・28 の Amplify アクセスログでは、キャッシュを外れてサーバーまで届いたリクエストのうち
// AwarioBot 約4,100・MJ12bot 約2,600・Baiduspider 約670・SemrushBot 約520・CogBot 約270 を占め、
// ページごとに Supabase を読むので Egress を押し上げていた（AwarioBot は 11/25 だけでサーバー行きの約9%）。
// Baidu からの来訪も同じログに1件も無い。Google・Bing・検索用 AI（OAI-SearchBot・PerplexityBot など）は対象外。
const blockedCrawlers = [
  'AwarioBot',
  'MJ12bot',
  'SemrushBot',
  'AhrefsBot',
  'DotBot',
  'Baiduspider',
  'CogBot',
  'KeenableBot',
  'Reflectionbot',
  'Bytespider',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: commonDisallow,
      },
      {
        userAgent: aiTrainingCrawlers,
        allow: '/',
        disallow: [...commonDisallow, '/p/'],
      },
      {
        userAgent: blockedCrawlers,
        disallow: '/',
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
