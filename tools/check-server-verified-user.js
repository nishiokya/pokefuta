// サーバーのコードで `auth.getSession()` を使っていないことを検査する。
//
// 背景: `getSession()` の `session.user` はクッキーの中身をそのまま返すだけで、署名を
// 検証しない。利用者は自分のクッキーを書き換えられるので、その user ID で本人確認・
// 持ち主の判定をすると他人になりすませる（写真削除は持ち主の照合のあと DB より先に
// R2 の実体を消していた）。サーバーでは src/lib/supabase/verified-user.ts の
// getVerifiedUser()（`auth.getUser()` で Supabase Auth に確かめる）を使う。
//
// ブラウザのコード（'use client'）は自分の端末の値を読むだけなので対象外。

const fs = require('fs');
const path = require('path');
const { stripComments, collectSourceFiles } = require('./lib/select-chains');

const root = path.resolve(__dirname, '..');

// 例外は理由と一緒に置く。
const ALLOWLIST = {
  // 投稿画面の前で、未ログインならログイン画面へ送るだけ。本人の判定には使わない
  // （書き換えたクッキーで通っても、投稿 API が getVerifiedUser() で弾く）。
  'src/middleware.ts': 'ログイン画面への振り分けだけに使う',
};

const violations = [];
for (const file of collectSourceFiles(path.join(root, 'src'))) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  if (ALLOWLIST[rel]) continue;
  const code = stripComments(fs.readFileSync(file, 'utf8'));
  if (/^\s*['"]use client['"]/.test(code)) continue;
  const re = /\.auth\s*\.\s*getSession\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    const line = code.slice(0, m.index).split('\n').length;
    violations.push(`${rel}:${line}`);
  }
}

if (violations.length > 0) {
  console.error('サーバーのコードで auth.getSession() を使っています（user が検証されない）:');
  for (const v of violations) console.error(`  ${v}`);
  console.error('getVerifiedUser()（src/lib/supabase/verified-user.ts）に置き換えてください。');
  process.exit(1);
}
console.log('server verified-user check passed');
