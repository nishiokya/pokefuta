// 自分の訪問・写真を書き換える fetch を ownVisitsWrite() で包んでいるかを検査する。
//
// 背景: スタンプ帳（/visits）は自分の訪問一覧を同じタブで数分使い回す（src/lib/own-visits-cache.ts）。
// 書き換えのときに捨て忘れると、投稿・削除・非公開にした結果がスタンプ帳に数分出てこない。
//
// 検査すること: src/ の画面側（src/app/api を除く）で、
//   fetch(`/api/visits/<id>`, { method: 'PATCH' | 'DELETE' | ... })
//   fetch('/api/visits/publish-all', { method: 'POST' })
//   fetch('/api/image-upload', { method: 'POST' })
// のような書き込みを見つけたら、その fetch が ownVisitsWrite( の中にあること（同じ行）。
// いいね・コメント・ブックマーク（/api/visits/<id>/like など）は一覧の中身を変えないので対象外。

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'src');
const LOOKAHEAD = 4;

const WRITE_URL = /fetch\(\s*[`'"]\/api\/(visits\/(\$\{[^}]+\}|publish-all)[`'"]|image-upload[`'"])/;
const WRITE_METHOD = /method:\s*['"](POST|PUT|PATCH|DELETE)['"]/;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full === path.join(srcDir, 'app', 'api')) continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const violations = [];
for (const file of walk(srcDir)) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!WRITE_URL.test(line)) return;
    const ahead = lines.slice(i, i + LOOKAHEAD + 1).join('\n');
    if (!WRITE_METHOD.test(ahead)) return; // GET
    if (!/ownVisitsWrite\(\s*fetch\(/.test(line)) {
      violations.push(`${path.relative(root, file)}:${i + 1}`);
    }
  });
}

if (violations.length > 0) {
  console.error('自分の訪問・写真を書き換える fetch が ownVisitsWrite() で包まれていません（src/lib/own-visits-cache.ts）:');
  violations.forEach((v) => console.error(`  ${v}`));
  process.exit(1);
}
console.log('own-visits cache invalidation check passed');
