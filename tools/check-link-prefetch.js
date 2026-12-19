// next/link の <Link> に prefetch={false} が付いているかを検査する。
//
// 背景: ビューポートに入ったリンクの先読み（?_rsc=）が CloudFront でキャッシュキーを割り、
// SSR の起動の4割を占めていた（#528）。Next 14 には全体で止める設定が無いので、
// <Link> ごとに prefetch={false} を書いている。付け忘れた1本から先読みが戻る
// （#528 の後に入った #530 のリンクで実際に起きた）。
//
// 検査すること: src/ の .tsx で next/link を読み込んでいるファイルの、
// <Link ...> の開きタグすべてに prefetch={false} があること。

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'src');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

/** start（"<Link" の位置）から開きタグの終わりまでを返す。{...} の中の > は数えない */
function openingTag(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

const violations = [];
for (const file of walk(srcDir)) {
  const text = fs.readFileSync(file, 'utf8');
  if (!/from\s+['"]next\/link['"]/.test(text)) continue;
  const re = /<Link(?=[\s>])/g;
  let m;
  while ((m = re.exec(text))) {
    const tag = openingTag(text, m.index);
    if (!/\bprefetch=\{false\}/.test(tag)) {
      const line = text.slice(0, m.index).split('\n').length;
      violations.push(`${path.relative(root, file)}:${line}`);
    }
  }
}

if (violations.length > 0) {
  console.error('next/link の <Link> に prefetch={false} がありません（先読みが SSR を起こすため。#528）:');
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log('link prefetch check passed');
