/**
 * Google Analytics 4 ユーティリティ関数
 * 型安全なGA追跡とSSR対応
 */

import type { SubmissionErrorType } from './submission-error';
import { getTrackerReferralParams } from './tracker-referral';

// ==========================================
// 型定義
// ==========================================

export interface GAEventParams {
  [key: string]: string | number | boolean | string[] | undefined;
}

export interface GAUserProperties {
  [key: string]: string | number | boolean | undefined;
}

/** pokefuta.com 共通イベントパラメータ */
export interface PokefutaEventParams extends GAEventParams {
  site_type?: 'photo' | 'map';
  manhole_id?: string | number;
  prefecture?: string;
  referral_prefecture?: string; // 図鑑の流入元県slug。投稿先のprefectureとは別の軸
  pokemon_ids?: string;    // カンマ区切り文字列 (GA4は配列非対応)
  is_logged_in?: boolean;
  source_app?: 'tracker' | 'map';
  surface?: string;        // イベント発生箇所。GA予約語の source は使用しない
}

// ==========================================
// 投稿ファネル
//
// キャラふた（/upload）とデザインふた（/design-manholes/new）で同じイベント名を使い、
// submission_kind で出し分ける。GA4 の探索は1つのファネル定義で両方を見られる。
// ==========================================

export type SubmissionKind = 'character' | 'design';

/**
 * 送信に進めず止まった理由。ここが「静かな離脱」の可視化そのものなので、
 * return するだけの分岐を足したら必ずこの一覧にも足す。
 */
export const SUBMISSION_BLOCK_REASONS = [
  'invalid_gps',              // 写真にGPSが無い
  'no_nearby_manhole',        // 50m以内に登録済みの蓋が無い
  'hint_gps_mismatch',        // マンホール詳細から来たが、写真の位置が50m以内の別の蓋を指している（どちらか選ぶまで止まる）
  'too_far',                  // 蓋から50m以上離れている
  'manhole_location_missing', // 蓋側に座標が無い
  'manholes_unavailable',     // 蓋の一覧を取得できなかった
  'official_manhole_nearby',  // 公式ポケふたが近く、「別のマンホールです」の確認を求めて止めた（409）
  'unsupported_format',       // 画像形式を変換できなかった
  'suspended',                // 投稿受付を停止中
] as const;

export type SubmissionBlockReason = (typeof SUBMISSION_BLOCK_REASONS)[number];

/**
 * ブロックが**いつ**起きたか。理由（block_reason）と直交する軸で、
 * これが無いと「送信前に止まった人」と「送信したのに差し戻された人」が同じ数に混ざる。
 *
 * postsend は送信済みの試行の終端でもある。この軸があって初めて
 * `p_photo_upload_start = complete + failed + blocked{postsend}` が成り立つ。
 */
export const SUBMISSION_BLOCK_PHASES = [
  'entry',    // 画面に着いた時点で既に進めない（停止中、蓋の一覧が取れない）
  'photo',    // 写真を選んだ直後の判定で止まった
  'presend',  // 送信ボタンを押した後、送信前の再チェック・圧縮で止まった
  'postsend', // 送信したがサーバーが差し戻した（障害ではない 4xx/5xx）
] as const;

export type SubmissionBlockPhase = (typeof SUBMISSION_BLOCK_PHASES)[number];

/**
 * ブロックの性質。**打ち手の持ち主で分ける**（理由の粒度では誰が直すのか判らない）。
 * 理由を足したら下の対応表がコンパイルエラーになるので、分類漏れは起きない。
 */
export const SUBMISSION_BLOCK_CLASSES = [
  'photo',     // 利用者の写真そのものの問題。打ち手はUIの事前説明
  'proximity', // 位置関係の問題。打ち手は判定の閾値と蓋データ
  'catalog',   // 蓋データの欠損。打ち手はデータ補修
  'system',    // こちら側の障害。打ち手は修正
  'policy',    // 運用judgment で止めている。打ち手は運用
] as const;

export type SubmissionBlockClass = (typeof SUBMISSION_BLOCK_CLASSES)[number];

export const SUBMISSION_BLOCK_CLASS_BY_REASON: Record<SubmissionBlockReason, SubmissionBlockClass> = {
  invalid_gps: 'photo',
  unsupported_format: 'photo',
  no_nearby_manhole: 'proximity',
  hint_gps_mismatch: 'proximity',
  too_far: 'proximity',
  official_manhole_nearby: 'proximity',
  manhole_location_missing: 'catalog',
  manholes_unavailable: 'system',
  suspended: 'policy',
};

/**
 * 系統ごとに**起こりうる**理由。片方でしか起きない理由をゼロ件で眺めても
 * 「起きていない」のか「送っていない」のか判らないので、期待値を先に書く。
 * `tools/check-ga4-contract.js` が実装側の呼び出しと突き合わせる。
 */
export const SUBMISSION_BLOCK_REASONS_BY_KIND: Record<SubmissionKind, readonly SubmissionBlockReason[]> = {
  character: [
    'invalid_gps',
    'no_nearby_manhole',
    'hint_gps_mismatch',
    'too_far',
    'manhole_location_missing',
    'manholes_unavailable',
    'unsupported_format',
  ],
  design: [
    'invalid_gps',
    'manholes_unavailable',
    'official_manhole_nearby',
    'unsupported_format',
    'suspended',
  ],
};

/** 失敗がどの段階で起きたか。原因の切り分けに使う。 */
export type SubmissionStage = 'compress' | 'upload' | 'persist';

/**
 * 写真をどう選んだか。
 * その場で撮ればEXIFにGPSが乗るが、ライブラリやSNS経由の写真は剥がれていることが多い。
 * `invalid_gps` の主因を説明できるのはこの軸なので、写真選択以降の全イベントに載せる。
 */
export type PhotoSource = 'camera' | 'library';

/**
 * 離脱時点で到達していた最も先のステップ。完了は離脱ではないので含めない。
 * `failed` は「失敗した後そのまま去った」— 再試行して完了した人と区別できる。
 */
export type SubmissionStep = 'start' | 'photo_selected' | 'blocked' | 'submitting' | 'failed';

export interface NearbyRadiusChangeParams extends PokefutaEventParams {
  /** 検索半径（km）。文字列 `radius:30km` ではなく数値で送る。 */
  radius_km: number;
  /** その半径で返ってきた件数。 */
  result_count: number;
}

export interface SubmissionEventParams extends PokefutaEventParams {
  submission_kind: SubmissionKind;
  photo_source?: PhotoSource;
  /**
   * この到達の中で何回目の送信か。`submitting()` ごとに増える（送信前は 0）。
   * 再送は同じ人の同じ投稿なので、これが無いと失敗率が試行の数だけ水増しされる。
   */
  attempt_no?: number;
}

export interface SubmissionEntryParams extends SubmissionEventParams {
  surface: string;
}

export interface SubmissionPhotoSelectedParams extends SubmissionEventParams {
  photo_source: PhotoSource;
  has_gps: boolean;
  has_exif_datetime?: boolean;
}

/**
 * 投稿しないままページを離れたこと。`pagehide` で1回だけ送る。
 * ファネルの段差は「どこで落ちたか」しか示さないが、こちらは
 * 滞在時間と、止まっていた理由（block_reason）を併せて残す。
 */
export interface SubmissionAbandonedParams extends SubmissionEventParams {
  last_step: SubmissionStep;
  dwell_ms: number;
  block_reason?: SubmissionBlockReason;
  block_phase?: SubmissionBlockPhase;
}

export interface SubmissionBlockedParams extends SubmissionEventParams {
  block_reason: SubmissionBlockReason;
  /** いつ止まったか。理由と直交する軸なので、理由と必ずセットで送る。 */
  block_phase: SubmissionBlockPhase;
  /**
   * 打ち手の持ち主。`block_reason` から機械的に決まるので呼び出し側では指定しない。
   * helper が `SUBMISSION_BLOCK_CLASS_BY_REASON` から付け直すため、ここに値を入れても
   * 送信時に**捨てられる**（`PokefutaEventParams` の索引シグネチャがあるので型では防げない）。
   */
  block_class?: never;
  /**
   * この写真で同じ（理由 × 位置）を既に送っているか。
   * 「どれだけの局面が詰まったか」は `is_repeat:false` だけを数える。再送のたびに
   * 増える生の件数をそのまま読むと、詰まりの深刻さを取り違える。
   * ただしこれも件数であって**人数ではない**（1人が写真を選び直せば何件でも出る）。
   */
  is_repeat?: boolean;
  /** 画面のエラー文に出した問い合わせ用のコード（`src/lib/error-ref.ts`）。問い合わせからこのイベントを引く。 */
  error_ref?: string;
}

export interface SubmissionCompleteParams extends SubmissionEventParams {
  /** デザインふた固有。掲載されたか確認待ちか（キャラふたに審査は無い）。 */
  review_status?: string;
  upload_duration_ms?: number;
  /** 任意入力（ひとこと・説明）を書いたか。両系統で同じ意味にする。 */
  has_note?: boolean;
}

export interface SubmissionFailedParams extends SubmissionEventParams {
  stage: SubmissionStage;
  status_code?: number;
  /** API が返す機械可読なコード。`src/lib/api-error-code.ts` を参照。 */
  error_code?: string;
  /**
   * サーバーが code を返せなかったとき用のクライアント側の分類。
   * `src/lib/analytics/submission-error.ts` で両系統とも同じ規則を使う。
   */
  error_type?: SubmissionErrorType;
  /** 画面のエラー文に出した問い合わせ用のコード（`src/lib/error-ref.ts`）。 */
  error_ref?: string;
}

/**
 * 投稿ファネルの台帳。`tools/check-ga4-contract.js` がこの並びを正として、
 * 両フローが全ステップを送っているかを検査する。順序はファネルの順序。
 */
export const SUBMISSION_FUNNEL_EVENTS = [
  'p_submission_entry',          // 1. 投稿導線のクリック（補助。分母には使わない）
  'p_submission_start',          // 2. 投稿画面に到達（ファネルの起点）
  'p_submission_photo_selected', // 3. 写真を選んだ
  'p_submission_blocked',        // 4. 送信に進めず止まった
  'p_photo_upload_start',        // 5. 送信した
  'p_photo_upload_complete',     // 6a. 完了（キーイベント）
  'p_submission_failed',         // 6b. 失敗（キーイベントにしない）
  'p_submission_abandoned',      // 6c. 投稿せずに離脱（pagehide で1回だけ）
] as const;

export interface GoFriendEventParams extends GAEventParams {
  /** 発生箇所。GA4 予約語の source は使わない。 */
  surface: string;
}

export interface GoFriendSavedParams extends GoFriendEventParams {
  /** 保存後に募集中として公開されているか。設定率と公開率を分けて見る。 */
  is_open: boolean;
  /** ひとことを書いたか。フリーワードの中身は送らない（個人情報が混じりうる）。 */
  has_note: boolean;
}

/**
 * Pokémon GO フレンド募集の台帳。`tools/check-ga4-contract.js` が
 * 「定義だけあって誰も送っていない」状態を落とす。
 *
 * 分母の取り方は投稿ファネルと同じ考え方で、導線クリックではなく**画面到達**を使う。
 * 導線は散らばって取りこぼす（2026-08-10 の #208 で同じ判断をしている）。
 */
export const GO_FRIEND_EVENTS = [
  'p_go_friend_edit_view',  // 1. プロフィール編集画面に到達（設定率の分母）
  'p_go_friend_saved',      // 2. トレーナーコードを保存した
  'p_go_friend_card_view',  // 3. 公開ページで募集カードが表示された（コピー率の分母）
  'p_go_friend_code_copy',  // 4. コードをコピーした
] as const;

/**
 * スレッドの賑わい。**設計の当否はこの次元での分解でしか答えられない。**
 *
 * 「コメント欄を目立たせれば書かれる」という仮説が正しいなら、
 * `p_comment_posted / p_comment_thread_view` は `active` で高く `empty` で低いはず。
 * 全部の状態で等しく低いなら、問題はUIではなく**部屋あたりの観客がいない**ことで、
 * 次の打ち手は蓋ページの磨き込みではなく部屋の単位を変えること（県 / ポケモン / ルート）。
 */
export const COMMENT_THREAD_STATES = [
  'empty',   // 0件。482枚のうち大半がこれ
  'single',  // 1件
  'small',   // 2件
  'active',  // 3件以上
] as const;

export type CommentThreadState = (typeof COMMENT_THREAD_STATES)[number];

export function commentThreadState(commentCount: number): CommentThreadState {
  if (commentCount <= 0) return 'empty';
  if (commentCount === 1) return 'single';
  if (commentCount === 2) return 'small';
  return 'active';
}

export interface CommentEventParams extends GAEventParams {
  /** 発生箇所。GA4 予約語の source は使わない。 */
  surface: string;
  thread_state: CommentThreadState;
}

export interface CommentThreadViewParams extends CommentEventParams {
  /** スレッドの件数そのもの。カスタム**指標**として登録が要る。 */
  thread_size: number;
}

export interface CommentPostedParams extends CommentEventParams {
  /** 返信か。Phase 1b では常に false（返信UIは通知と同時に出す）。 */
  is_reply: boolean;
  /** 候補ボタンを1つでも使ったか（p_visit_tip_saved と同じカスタムディメンション） */
  used_suggestion: boolean;
}

export interface CommentFailedParams extends CommentEventParams {
  /**
   * 'invalid_content' / 'unauthorized' / 'network' / 'unexpected'
   * レート制限を入れ直すときに 'rate_limited' を足す（今は 429 を返す経路が無い）。
   */
  error_code: string;
  status_code?: number;
}

/**
 * 蓋コメントの台帳。`tools/check-ga4-contract.js` が
 * 「定義だけあって誰も送っていない」状態を落とす。
 *
 * **コメント総数を指標にしない。** 6→30 は5倍だが何も意味しない。
 * 見るのは `p_comment_posted / p_comment_thread_view` を thread_state で割ったもの。
 *
 * `compose_start` はあるのに `posted` が無い＝コンポーザ / 文字数UIの問題。
 * `compose_start` すら無い＝発見・配置の問題。
 * **別の修正であり、両方のイベントが無いと区別できない。**
 *
 * デプロイ前に GA4 管理画面で登録が要る（遡及しない）:
 *   カスタムディメンション … thread_state, is_reply
 *   カスタム指標         … thread_size
 *   （surface / error_code / is_logged_in は登録済み）
 */
export const COMMENT_EVENTS = [
  'p_comment_thread_view',        // 1. スレッドが描画された（**分母**。PVではない）
  'p_comment_login_prompt_click', // 2. 未ログインがコンポーザを叩いた
  'p_comment_compose_start',      // 3. 最初のキーストローク
  'p_comment_submit',             // 4. 送信した
  'p_comment_posted',             // 5a. 投稿できた（キーイベント）
  'p_comment_failed',             // 5b. 失敗（キーイベントにしない）
  'p_comment_delete',             // 6. 自分のコメントを消した
  'p_comment_report',             // 7. 通報した
] as const;

/**
 * 「次に来る人へひとこと」の台帳。`tools/check-ga4-contract.js` が送信漏れを落とす。
 *
 * 見るのは `p_visit_tip_saved / p_visit_tip_prompt_view` を surface で割ったもの。
 * 投稿画面（upload_form）には prompt_view が無い。こちらの分母は
 * `p_photo_upload_complete`（has_note で既に取れている）。
 *
 * `p_visit_tip_saved` は GA4 でキーイベントに登録する。
 * デプロイ前に GA4 管理画面で登録が要る（遡及しない）:
 *   カスタムディメンション … used_suggestion
 *   （surface / manhole_id は登録済み）
 */
export const VISIT_TIP_EVENTS = [
  'p_visit_tip_prompt_view', // 1. 後から書く導線が表示された（投稿完了画面）
  'p_visit_tip_saved',       // 2. ひとことを保存した（キーイベント）
] as const;

/**
 * ひとことの書き込み口。投稿画面 / 投稿完了画面 / 蓋の詳細で「ひとこと無しの自分の訪問」に頼むカード。
 * 蓋の詳細の掲示板の入力欄は p_comment_posted で数える（こちらには入れない）。
 */
export type VisitTipSurface = 'upload_form' | 'upload_complete' | 'manhole_own_visit';

export interface VisitTipEventParams extends GAEventParams {
  /** 発生箇所。GA4 予約語の source は使わない。 */
  surface: VisitTipSurface;
  manhole_id?: number;
}

export interface VisitTipSavedParams extends VisitTipEventParams {
  /** 候補ボタンを1つでも使ったか。候補が書き出しの壁を下げているかを見る */
  used_suggestion: boolean;
}

/**
 * まとめて投稿（/upload/bulk）の台帳。`tools/check-ga4-contract.js` が送信漏れを落とす。
 *
 * 1枚ずつの投稿ファネル（SUBMISSION_FUNNEL_EVENTS）とは混ぜない。混ぜると
 * `p_photo_upload_start = complete + failed + blocked{postsend}` の等式が崩れる。
 * 投稿の総数は `p_photo_upload_complete` の件数 + `p_bulk_complete` の photo_succeeded で見る。
 *
 * デプロイ前に GA4 管理画面で登録が要る（遡及しない）:
 *   カスタムディメンション … なし（数はカスタム指標にする場合のみ登録）
 *   カスタム指標 … file_count / ok_count / posted_count / far_count / no_gps_count /
 *                  photo_count / visit_count / photo_succeeded / photo_failed / new_manhole_count
 */
export const BULK_UPLOAD_EVENTS = [
  'p_bulk_start',          // 1. まとめて投稿の画面に到達（分母）
  'p_bulk_files_selected', // 2. 写真を選んで読み終えた（振り分けの内訳つき）
  'p_bulk_submit',         // 3. 投稿ボタンを押した
  'p_bulk_complete',       // 4. 送り終えた（成功・失敗の枚数つき。中止も含む）
] as const;

export interface BulkStartParams extends GAEventParams {
  is_logged_in: boolean;
  /** Android は写真を選ばせず PC へ案内する。その表示が出た到達を分けて見る */
  is_android: boolean;
}

export interface BulkFilesSelectedParams extends GAEventParams {
  file_count: number;
  ok_count: number;
  posted_count: number;
  far_count: number;
  no_gps_count: number;
}

export interface BulkSubmitParams extends GAEventParams {
  photo_count: number;
  visit_count: number;
  is_public: boolean;
}

export interface BulkCompleteParams extends GAEventParams {
  photo_succeeded: number;
  photo_failed: number;
  new_manhole_count: number;
  /** 中止ボタンで止めたか、送信の途中でページを離れたか（離れた場合は pagehide / アンマウントで送る） */
  is_aborted: boolean;
  /**
   * この回の失敗で一番多かった原因。API が返す code（`src/lib/api-error-code.ts`）を優先し、
   * 無ければ classifyClientSubmissionError の種別。失敗が無ければ送らない。
   * 1枚ずつの p_submission_failed.error_code と同じ値の空間（まとめて投稿の失敗はこちらで集計する）
   */
  error_code?: string;
}

export interface TitleReportParams extends GAEventParams {
  /** 発生箇所。GA4 予約語の source は使わない。 */
  surface: string;
  manhole_id: number;
  /** wrong = 既存タグの間違い指摘 / suggest = 足りないタグの提案 */
  kind: 'wrong' | 'suggest';
  /** 指摘されたタグ（manhole.titles[].key）。どの生成規則が外れやすいかを見る。提案では無い */
  title_key?: string;
}

export interface ApiErrorEventParams extends GAEventParams {
  api_path: string;
  endpoint?: string;
  status_code: number;
  method: string;
  error_message?: string;
  is_logged_in?: boolean | 'unknown';
  page_type?: string;
  component?: string;
}

// ==========================================
// グローバル型拡張
// ==========================================

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: any[]) => void;
  }
}

// ==========================================
// ヘルパー関数: SSR チェック
// ==========================================

function isClientSide(): boolean {
  return typeof window !== 'undefined';
}

const ANALYTICS_HOSTS = new Set(['pokefuta.com', 'www.pokefuta.com']);

export function isProductionAnalyticsHost(hostname: string): boolean {
  return ANALYTICS_HOSTS.has(hostname.toLowerCase());
}

function isGtagAvailable(): boolean {
  return (
    isClientSide() &&
    isProductionAnalyticsHost(window.location.hostname) &&
    typeof window.gtag === 'function'
  );
}

// ==========================================
// auth 状態（全イベント自動付与用）
// ==========================================

let _analyticsIsLoggedIn: boolean | null = null;

/** ApiErrorAnalytics や認証フローから呼ぶ。全イベントに is_logged_in が自動付与される。 */
export function setAnalyticsAuthState(isLoggedIn: boolean): void {
  _analyticsIsLoggedIn = isLoggedIn;
}

// ==========================================
// コア関数: イベント送信
// ==========================================

export function trackEvent(
  eventName: string,
  eventParams?: GAEventParams,
  context?: GAEventParams
): void {
  if (!isGtagAvailable()) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[GA] gtag not available. Event not tracked:', eventName);
    }
    return;
  }

  const enrichedParams: GAEventParams = {
    site_type: 'photo',
    page_path: isClientSide() ? window.location.pathname : undefined,
    page_title: isClientSide() ? document.title : undefined,
    event_timestamp: new Date().toISOString(),
    user_locale: navigator.language || 'ja-JP',
    is_logged_in: _analyticsIsLoggedIn !== null ? _analyticsIsLoggedIn : undefined,
    ...context,
    ...eventParams,
    ...getTrackerReferralParams(),
  };

  if (process.env.NODE_ENV === 'development') {
    console.log('[GA Event]', {
      event: eventName,
      params: enrichedParams,
      timestamp: new Date().toISOString(),
    });
  }

  try {
    window.gtag!('event', eventName, enrichedParams);
  } catch (error) {
    console.error('[GA] Failed to track event:', eventName, error);
  }
}

// ==========================================
// ページビュー関数
// ==========================================

export function trackPageView(
  pagePath: string,
  pageTitle: string,
  pageType?: string,
  isLoggedIn: boolean = false
): void {
  trackEvent('p_page_view', {
    page_path: pagePath,
    page_title: pageTitle,
    page_type: pageType,
    is_logged_in: isLoggedIn,
  });
}

// ==========================================
// ユーザー設定関数
// ==========================================

export function setUserId(userId: string): void {
  if (!isGtagAvailable()) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[GA] gtag not available. User ID not set.');
    }
    return;
  }

  try {
    window.gtag!('set', { 'user_id': userId });
    if (process.env.NODE_ENV === 'development') {
      console.log('[GA] User ID set');
    }
  } catch (error) {
    console.error('[GA] Failed to set user ID:', error);
  }
}

export function clearUserId(): void {
  if (!isGtagAvailable()) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[GA] gtag not available. User ID not cleared.');
    }
    return;
  }

  try {
    window.gtag!('set', { 'user_id': null });
    if (process.env.NODE_ENV === 'development') {
      console.log('[GA] User ID cleared');
    }
  } catch (error) {
    console.error('[GA] Failed to clear user ID:', error);
  }
}

export function setUserProperties(properties: GAUserProperties): void {
  if (!isGtagAvailable()) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[GA] gtag not available. User properties not set.');
    }
    return;
  }

  try {
    window.gtag!('set', { user_properties: properties });
    if (process.env.NODE_ENV === 'development') {
      console.log('[GA] User properties set:', properties);
    }
  } catch (error) {
    console.error('[GA] Failed to set user properties:', error);
  }
}

// ==========================================
// pokefuta.com イベント (p_ prefix)
// ==========================================

export const pokefutaEvents = {
  // --- 認証系 ---
  loginStart:          (p?: PokefutaEventParams) => trackEvent('p_login_start', p),
  loginSuccess:        (p?: PokefutaEventParams) => trackEvent('p_login_success', p),
  signupStart:         (p?: PokefutaEventParams) => trackEvent('p_signup_start', p),
  signupComplete:      (p?: PokefutaEventParams) => trackEvent('p_signup_complete', p),
  signupEmailConfirmed:(p?: PokefutaEventParams) => trackEvent('p_signup_email_confirmed', p),
  logout:              (p?: PokefutaEventParams) => trackEvent('p_logout', p),

  // --- 訪問記録系 ---
  /**
   * 訪問記録が1件できたこと。**ファネルの完了は p_photo_upload_complete が正**で、
   * こちらはキャラふた固有の意味に絞る（両者を同じパラメータで送ると完了数が二重に見える）。
   */
  visitRegister:       (p?: PokefutaEventParams) => trackEvent('p_visit_register', p),
  visitDelete:         (p?: PokefutaEventParams) => trackEvent('p_visit_delete', p),
  /** 登録後の公開/非公開切り替え。params: is_public(切替後), surface */
  visitVisibilityChange:    (p?: PokefutaEventParams) => trackEvent('p_visit_visibility_change', p),
  /** 非公開バナーのタップ。params: private_count */
  privateVisitsBannerClick: (p?: PokefutaEventParams) => trackEvent('p_private_visits_banner_click', p),
  passportOpen:        (p?: PokefutaEventParams) => trackEvent('p_passport_open', p),
  collectionOpen:      (p?: PokefutaEventParams) => trackEvent('p_collection_open', p),

  // --- 投稿ファネル（SUBMISSION_FUNNEL_EVENTS の順） ---
  submissionEntry:         (p: SubmissionEntryParams)         => trackEvent('p_submission_entry', p),
  submissionStart:         (p: SubmissionEventParams)         => trackEvent('p_submission_start', p),
  submissionPhotoSelected: (p: SubmissionPhotoSelectedParams) => trackEvent('p_submission_photo_selected', p),
  submissionBlocked:       (p: SubmissionBlockedParams)       => {
    // block_class は理由から機械的に決まる台帳の値。呼び出し側が渡した値で
    // 上書きされないよう、spread から取り除いてから**後ろに**載せる。
    // （順序を戻すと `block_reason:'suspended', block_class:'system'` が通ってしまい、
    //   打ち手の持ち主で見る集計が黙って壊れる）
    const { block_class: _ignored, ...rest } = p;
    return trackEvent('p_submission_blocked', {
      ...rest,
      block_class: SUBMISSION_BLOCK_CLASS_BY_REASON[p.block_reason],
    });
  },
  /** 送信（fetch 直前）。submission_kind は必須 — 付け忘れは型で落ちる。 */
  photoUploadStart:        (p: SubmissionEventParams)         => trackEvent('p_photo_upload_start', p),
  /** 完了。写真館の主要コンバージョンで、GA4 のキーイベントはこれだけにする。 */
  photoUploadComplete:     (p: SubmissionCompleteParams)      => trackEvent('p_photo_upload_complete', p),
  /** 失敗。エラーをキーイベントにしない（gtag.ts 末尾の経緯を参照）。 */
  submissionFailed:        (p: SubmissionFailedParams)        => trackEvent('p_submission_failed', p),
  submissionAbandoned:     (p: SubmissionAbandonedParams)     => trackEvent('p_submission_abandoned', p),

  // --- 写真閲覧系 ---
  photoView:           (p?: PokefutaEventParams) => trackEvent('p_photo_view', p),
  photoExpand:         (p?: PokefutaEventParams) => trackEvent('p_photo_expand', p),

  // --- 回遊系 ---
  manholeDetailOpen:   (p?: PokefutaEventParams) => trackEvent('p_manhole_detail_open', p),
  prefectureOpen:      (p?: PokefutaEventParams) => trackEvent('p_prefecture_open', p),
  userProfileOpen:     (p?: PokefutaEventParams) => trackEvent('p_user_profile_open', p),
  mapReturn:           (p?: PokefutaEventParams) => trackEvent('p_map_return', p),

  // --- ソーシャル共有系 ---
  shareClick:          (p?: PokefutaEventParams) => trackEvent('p_share_click', p),
  shareX:              (p?: PokefutaEventParams) => trackEvent('p_share_x', p),
  shareLine:           (p?: PokefutaEventParams) => trackEvent('p_share_line', p),
  copyLink:            (p?: PokefutaEventParams) => trackEvent('p_copy_link', p),

  // --- 旅・位置情報系 ---
  nearbyOpen:          (p?: PokefutaEventParams) => trackEvent('p_nearby_open', p),
  /** 「現在地の近く」の検索半径を変えた。標準イベント `search` を半径スライダーに
   *  使っていたため、GA4 の検索レポートが `radius:30km` で汚染されていた。
   *  半径は数値（`radius_km`）で送る。 */
  nearbyRadiusChange:  (p: NearbyRadiusChangeParams) => trackEvent('p_nearby_radius_change', p),
  geolocationEnable:   (p?: PokefutaEventParams) => trackEvent('p_geolocation_enable', p),
  routeOpen:           (p?: PokefutaEventParams) => trackEvent('p_route_open', p),

  // --- SNS導線系 ---
  xLinkClick:          (p?: PokefutaEventParams) => trackEvent('p_x_link_click', p),
  /** 開発ブログ（はてなブログ）へのリンク。surface: header / site_switch / footer */
  blogLinkClick:       (p?: PokefutaEventParams) => trackEvent('p_blog_link_click', p),

  // --- Pokémon GO フレンド募集（GO_FRIEND_EVENTS の順） ---
  /** プロフィール編集画面に到達。設定率の分母。 */
  goFriendEditView:    (p: GoFriendEventParams)  => trackEvent('p_go_friend_edit_view', p),
  goFriendSaved:       (p: GoFriendSavedParams)  => trackEvent('p_go_friend_saved', p),
  /** 公開ページで募集カードが出た。コピー率の分母。 */
  goFriendCardView:    (p: GoFriendEventParams)  => trackEvent('p_go_friend_card_view', p),
  goFriendCodeCopy:    (p: GoFriendEventParams)  => trackEvent('p_go_friend_code_copy', p),

  // --- 蓋コメント（COMMENT_EVENTS の順） ---
  /** スレッドが描画された。全コメント指標の分母。 */
  commentThreadView:   (p: CommentThreadViewParams) => trackEvent('p_comment_thread_view', p),
  /** 未ログインがコンポーザを叩いた。ゲートが何を失わせていたかを示す唯一の数字。 */
  commentLoginPrompt:  (p: CommentEventParams)   => trackEvent('p_comment_login_prompt_click', p),
  commentComposeStart: (p: CommentEventParams)   => trackEvent('p_comment_compose_start', p),
  commentSubmit:       (p: CommentEventParams)   => trackEvent('p_comment_submit', p),
  commentPosted:       (p: CommentPostedParams)  => trackEvent('p_comment_posted', p),
  commentFailed:       (p: CommentFailedParams)  => trackEvent('p_comment_failed', p),
  commentDelete:       (p: CommentEventParams)   => trackEvent('p_comment_delete', p),
  commentReport:       (p: CommentEventParams)   => trackEvent('p_comment_report', p),

  // 次に来る人へひとこと（VISIT_TIP_EVENTS）
  visitTipPromptView:  (p: VisitTipEventParams)  => trackEvent('p_visit_tip_prompt_view', p),
  visitTipSaved:       (p: VisitTipSavedParams)  => trackEvent('p_visit_tip_saved', p),

  // --- まとめて投稿（BULK_UPLOAD_EVENTS の順） ---
  bulkStart:          (p: BulkStartParams)         => trackEvent('p_bulk_start', p),
  bulkFilesSelected:  (p: BulkFilesSelectedParams) => trackEvent('p_bulk_files_selected', p),
  bulkSubmit:         (p: BulkSubmitParams)        => trackEvent('p_bulk_submit', p),
  bulkComplete:       (p: BulkCompleteParams)      => trackEvent('p_bulk_complete', p),

  // タグ（称号）の間違い指摘
  titleReport:         (p: TitleReportParams)    => trackEvent('p_title_report', p),
};

// ==========================================
// 内部エラー追跡。旧イベント名は GA4 でキーイベント登録されているため使用しない。
// ==========================================

export const errorEvents = {
  api: (
    endpoint: string,
    statusCode: number,
    method: string = 'GET',
    errorMessage?: string,
    additionalParams?: Pick<ApiErrorEventParams, 'is_logged_in' | 'page_type' | 'component'>
  ) =>
    trackEvent('p_api_error', {
      error_type: 'api_error',
      api_path: endpoint,
      endpoint,
      status_code: statusCode,
      method,
      error_message: errorMessage?.slice(0, 100),
      ...additionalParams,
    } satisfies ApiErrorEventParams),

  auth: (errorCode: string) =>
    trackEvent('p_auth_error', { error_code: errorCode }),

  app: (errorCode: string, errorType: string = 'unknown') =>
    trackEvent('p_app_error', { error_code: errorCode, error_type: errorType }),
};

// ==========================================
// デバッグ・初期化関数
// ==========================================

export function isGAInitialized(): boolean {
  return isGtagAvailable();
}

export function debugGA(): void {
  if (!isClientSide()) {
    console.log('[GA Debug] Not on client side');
    return;
  }

  console.log('[GA Debug]', {
    isGtagAvailable: isGtagAvailable(),
    gaId: process.env.NEXT_PUBLIC_GA_ID,
    dataLayerLength: window.dataLayer?.length || 0,
    userAgent: navigator.userAgent,
    cookiesEnabled: navigator.cookieEnabled,
  });

  if (window.dataLayer) {
    console.log('[GA dataLayer]', window.dataLayer.slice(-5));
  }
}
