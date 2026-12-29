/**
 * ポケふたの全国の枚数の控え。
 *
 * 正は DB の manhole の行数（`/api/site-stats` の `manholes`、一覧なら `fetchAllManholes()` の件数）。
 * 画面は取れた値を使い、これは読み込み前と取得失敗のときだけ出す。
 * 470（ログイン画面）・482（スタンプ帳の達成率）とページごとに書いた数字が古いまま残っていたので、ここに1つにした。
 * 2026-12-29 の DB で 496 枚。
 */
export const MANHOLE_TOTAL_FALLBACK = 496;
