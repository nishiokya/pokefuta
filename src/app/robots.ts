import { MetadataRoute } from 'next';

const baseUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://pokefuta.com'
).replace(/\/$/, '');

const commonDisallow = [
  '/api/',           // APIエンドポイント
  '/login',          // 認証ページ
  '/reset-password', // パスワードの再設定（メールのリンクからだけ来る）
  '/upload',         // アップロードページ（認証が必要）
  '/visits',         // 個人の訪問記録（認証が必要）
];

// 公開スタンプ帳（/users/）と写真の個別ページ（/p/）は検索エンジンにも読ませない。
// どちらも1ページごとに Supabase を毎回読む（非公開に戻した訪問をすぐ消すためキャッシュしない）。
// 2026-11-28・29 の Amplify アクセスログでは Googlebot・bingbot が /users/ を1日 約440回、
// /p/ を 約135〜195回読んでいた一方、検索からの来訪は /users/ が1日1〜3件、/p/ が4〜10件だった。
// 検索流入は図鑑（data.pokefuta.com）とマンホールのページが担う。
// /users/ に人が来るのは本人が SNS に貼ったときなので、プレビュー用のボットは下で別に許可する。
const searchHiddenPaths = ['/users/', '/p/', '/trips/'];

// SNS のリンクプレビュー（カード画像）を作るボット。robots.txt に従うものがあるので、
// /users/・/p/ を読めるようにしておく（OGP 画像は /users/[id]/opengraph-image）。
const linkPreviewBots = ['Twitterbot', 'facebookexternalhit', 'Slackbot', 'Discordbot'];

// AI の学習用クローラー。2026-11-23 17:30〜18:30 JST に GPTBot と ClaudeBot が /p/ を約6,000回（2,518ページ）読み、
// 1ページあたり Supabase へ4〜5本のリクエストが出て Egress が跳ねた。
// 今は '*' と同じ扱いだが、'*' 側の禁止を緩めてもこちらは戻らないよう別に置いておく。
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
  // 禁止している /p/・/users/・/api/ も読むので、next.config.js の rewrites でも 403 にしている
  'meta-webindexer',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [...commonDisallow, ...searchHiddenPaths],
      },
      {
        userAgent: linkPreviewBots,
        allow: '/',
        disallow: commonDisallow,
      },
      {
        userAgent: aiTrainingCrawlers,
        allow: '/',
        disallow: [...commonDisallow, ...searchHiddenPaths],
      },
      {
        userAgent: blockedCrawlers,
        disallow: '/',
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
