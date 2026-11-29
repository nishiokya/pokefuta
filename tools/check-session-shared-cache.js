// ログイン状態（Set-Cookie）が共有キャッシュに載る形を検査する。
//
// 背景: CloudFront（Amplify）はキャッシュキーにクッキーを入れず、Set-Cookie 付きの応答も
// そのままキャッシュして別人に返す。Supabase のクッキーに束縛されたクライアントは、
// 読み出しのついでにトークンを更新して Set-Cookie を書く。この2つが重なると、
// 同じ URL を開いた別人にログイン状態が渡り、投稿が別人の名義で保存される。
//
// - 2026-09-26: API ルート（`createRouteHandlerClient` × `Cache-Control: public`）。#275 で修正
// - 2026-11-01 ほか: ミドルウェアが Set-Cookie を書く静的ページ（`/upload`・`/design-manholes/new`）。
//   静的ページには Next が `s-maxage=31536000` を付ける。#512 で修正
//
// 検査すること:
// 1. `src/middleware.ts` の matcher に入るページが、自分か上の layout で `force-dynamic` になっている
// 2. ミドルウェアが応答に `private, no-store` を付けている
// 3. `route.ts` が、クッキーを読むクライアントと共有キャッシュの指定を同じファイルに持っていない
//    （ただし、クッキーを読んだ応答を private にしていることを確かめたファイルは許可リストで通す）

const fs = require('fs');
const path = require('path');
const { stripComments } = require('./lib/select-chains');

const root = path.resolve(__dirname, '..');
const appDir = path.join(root, 'src', 'app');
const violations = [];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const read = (file) => stripComments(fs.readFileSync(file, 'utf8'));
const rel = (file) => path.relative(root, file);
const FORCE_DYNAMIC = /export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/;

// ---- 1・2. ミドルウェアと、その matcher に入るページ ----
const middlewareFile = path.join(root, 'src', 'middleware.ts');
const middleware = read(middlewareFile);
const matcherBlock = middleware.match(/matcher\s*:\s*\[([\s\S]*?)\]/);
if (!matcherBlock) {
  violations.push(`${rel(middlewareFile)}: matcher を読み取れない（この検査を更新すること）`);
} else {
  const patterns = [...matcherBlock[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const pattern of patterns) {
    // '/upload/:path*' → 'upload'。動的セグメント以降は配下全部として扱う
    const base = pattern.split('/:')[0].replace(/^\/|\/$/g, '');
    const baseDir = path.join(appDir, base);
    if (!fs.existsSync(baseDir)) {
      violations.push(`${rel(middlewareFile)}: matcher '${pattern}' に対応する ${rel(baseDir)} が無い`);
      continue;
    }
    const pages = walk(baseDir).filter((f) => /\/page\.(tsx?|jsx?)$/.test(f));
    for (const page of pages) {
      // ページから matcher の根元まで遡り、どこかで force-dynamic になっていればよい
      let dir = path.dirname(page);
      let dynamic = FORCE_DYNAMIC.test(read(page));
      while (!dynamic) {
        const layout = ['layout.tsx', 'layout.ts', 'layout.jsx', 'layout.js']
          .map((name) => path.join(dir, name))
          .find((f) => fs.existsSync(f));
        if (layout && FORCE_DYNAMIC.test(read(layout))) dynamic = true;
        if (dir === baseDir) break;
        dir = path.dirname(dir);
      }
      if (!dynamic) {
        violations.push(
          `${rel(page)}: ミドルウェアの matcher（'${pattern}'）に入るのに静的ページになっている。` +
            ` 自分か ${rel(baseDir)} までの layout に export const dynamic = 'force-dynamic' を置く`
        );
      }
    }
  }
}
// ミドルウェアの応答は、どの return でも noSharedCache() を通す。
// 文字列 'private, no-store' が1か所あるだけでは、新しく足した return 経路を守れない。
if (!/function\s+noSharedCache[\s\S]*?['"]Cache-Control['"]\s*,\s*NO_SHARED_CACHE/.test(middleware) ||
    !/const\s+NO_SHARED_CACHE\s*=\s*['"]private,\s*no-store['"]/.test(middleware)) {
  violations.push(`${rel(middlewareFile)}: noSharedCache()（Cache-Control: private, no-store を付ける関数）が無い`);
}
const resDefinition = middleware.match(/const\s+res\s*=\s*([^;]+);/);
if (!resDefinition || !/^noSharedCache\(\s*NextResponse\.next\(\)\s*\)$/.test(resDefinition[1].trim())) {
  violations.push(`${rel(middlewareFile)}: const res は noSharedCache(NextResponse.next()) にする`);
}
// 文字列・テンプレートリテラルの中身を同じ長さの空白に潰す（位置は保つ）。
// 中身の `}` や `return` を構文と取り違えないため。テンプレートの ${…} も中身ごと潰す
// （ミドルウェアの応答を ${} の中で作ることは無い前提）。
function maskStrings(source) {
  let out = '';
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') { out += '  '; i++; continue; }
      if (ch === quote) { quote = null; out += ch; continue; }
      out += ch === '\n' ? '\n' : ' ';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    out += ch;
  }
  return out;
}

// 対応する閉じ括弧まで切り出す。文字列は maskStrings() で潰したソースに使う
function blockEnd(source, openIndex) {
  const open = source[openIndex];
  const close = { '{': '}', '(': ')' }[open];
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    if (source[i] === open) depth++;
    else if (source[i] === close && --depth === 0) return i;
  }
  return source.length - 1;
}
const maskedMiddleware = maskStrings(middleware);
const fnStart = maskedMiddleware.search(/export\s+async\s+function\s+middleware/);
let middlewareBody = '';
if (fnStart < 0) {
  violations.push(`${rel(middlewareFile)}: export async function middleware が見つからない（この検査を更新すること）`);
} else {
  const braceIndex = maskedMiddleware.indexOf('{', maskedMiddleware.indexOf(')', fnStart));
  middlewareBody = maskedMiddleware.slice(braceIndex, blockEnd(maskedMiddleware, braceIndex) + 1);
  // createServerClient に渡すクッキーのコールバック（getAll / setAll）の return は応答ではないので外す
  let idx;
  while ((idx = middlewareBody.search(/cookies\s*:\s*\{/)) >= 0) {
    const open = middlewareBody.indexOf('{', idx);
    middlewareBody = middlewareBody.slice(0, idx) + middlewareBody.slice(blockEnd(middlewareBody, open) + 1);
  }
}
const lineOf = (needle) => maskedMiddleware.slice(0, Math.max(0, maskedMiddleware.indexOf(needle))).split('\n').length;
for (const m of middlewareBody.matchAll(/\breturn\b\s*([^;]*);/g)) {
  const value = m[1].trim();
  if (value === 'res' || value.startsWith('noSharedCache(')) continue;
  violations.push(`${rel(middlewareFile)}:${lineOf(m[0])}: return ${value || '(値なし)'} が noSharedCache() を通っていない`);
}
// 応答を noSharedCache() の外で作っていないか（変数に入れてから返す抜け道を塞ぐ）
for (const m of middlewareBody.matchAll(/(NextResponse\.(?:next|redirect|rewrite|json)\(|new\s+(?:Next)?Response\()/g)) {
  const before = middlewareBody.slice(Math.max(0, m.index - 'noSharedCache('.length), m.index);
  if (before !== 'noSharedCache(') {
    violations.push(`${rel(middlewareFile)}:${lineOf(m[0])}: ${m[1]}…) を noSharedCache() で包んでいない`);
  }
}

// ---- 3. route.ts: クッキーを読むクライアント × 共有キャッシュ ----
const COOKIE_CLIENT = /\b(createRouteHandlerClient|createServerComponentClient|createServerClient)\s*\(/;
// Cache-Control の指定としての public（単独でも、他の指定と並んでいても）と s-maxage を含む文字列リテラル
const STRING_LITERAL = /(['"`])((?:(?!\1)[^\n\\]|\\.)*)\1/g;
const SHARED_CACHE_DIRECTIVE = /(^|[\s,])public\s*(,|$)|s-maxage/;
const sharedCacheLiterals = (source) =>
  [...source.matchAll(STRING_LITERAL)].filter((m) => SHARED_CACHE_DIRECTIVE.test(m[2]));

// export async function GET / POST … の本文を、次の export まで切り出す
function handlerBodies(source) {
  const out = {};
  const starts = [...source.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE|HEAD)\b/g)];
  starts.forEach((m, i) => {
    out[m[1]] = source.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : source.length);
  });
  return out;
}

// 共有キャッシュの文字列が、すべて決まった条件の直後（三項演算子の「偽」側／「真」側）にあるか。
// 安全な分岐が1か所あるだけでなく、**どの** public / s-maxage もその条件の下にあることを見る。
const everyLiteralGuardedBy = (source, guard) =>
  sharedCacheLiterals(source).every((m) => guard.test(source.slice(Math.max(0, m.index - 400), m.index)));

// 許可リスト: クッキーを読んだ応答を private にしていることを確かめたもの。
// ファイルを丸ごと素通しにせず、安全の根拠になっている形がまだあるかを毎回確かめる。
const ROUTE_ALLOWLIST = {
  'src/app/api/visits/route.ts': {
    reason: '認証クッキー付きのリクエストは hasSupabaseAuthCookie() で private, no-store。public はクッキー無しのときだけ',
    // `… || hasSupabaseAuthCookie() ? 'private, no-store' : <ここ>`（文をまたがない）
    check: (s) => everyLiteralGuardedBy(
      s,
      /hasSupabaseAuthCookie\(\)\s*\?\s*['"]private,\s*no-store['"]\s*:[^;]*$/
    ),
  },
  'src/app/api/photo/[id]/avatar/route.ts': {
    reason: '公開写真は createAnonClient() で引いて public。クッキーを読んだときは private',
    // `isPublic && !readCookies ? <ここ> : private`
    check: (s) => /createAnonClient\(\)/.test(s) &&
      everyLiteralGuardedBy(s, /isPublic\s*&&\s*!readCookies\s*\?\s*$/),
  },
  'src/app/api/design-manholes/route.ts': {
    reason: 'クッキーを読むのは POST だけ。GET は createAnonClient()。POST の public は R2 に置くオブジェクトの cacheControl',
    check: (s) => {
      const h = handlerBodies(s);
      return Boolean(h.GET && h.POST) && !COOKIE_CLIENT.test(h.GET) && /createAnonClient\(\)/.test(h.GET) &&
        sharedCacheLiterals(h.POST).every((m) => /cacheControl\s*:\s*$/.test(h.POST.slice(0, m.index)));
    },
  },
  'src/app/api/image-upload/route.ts': {
    reason: 'public, max-age=31536000, immutable は R2 に置くオブジェクトの cacheControl で、HTTP 応答のヘッダーではない',
    check: (s) => sharedCacheLiterals(s).every((m) => /cacheControl\s*:\s*$/.test(s.slice(0, m.index))),
  },
};

const seenAllowlisted = new Set();
for (const file of walk(appDir).filter((f) => /\/route\.(tsx?|jsx?)$/.test(f))) {
  const source = read(file);
  if (!COOKIE_CLIENT.test(source) || sharedCacheLiterals(source).length === 0) continue;
  const key = rel(file);
  const allowed = ROUTE_ALLOWLIST[key];
  if (allowed) {
    seenAllowlisted.add(key);
    if (!allowed.check(source)) {
      violations.push(
        `${key}: 許可リストに入っているが、安全の根拠（${allowed.reason}）の形が見つからない。` +
          ' クッキーを読んだ応答が共有キャッシュに載らないか確かめ、直すか許可リストの条件を更新する'
      );
    }
    continue;
  }
  violations.push(
    `${key}: クッキーを読む Supabase クライアントと共有キャッシュ（public / s-maxage）が同じファイルにある。` +
      ' 公開データは createAnonClient() で読むか、クッキーを読んだ応答を private, no-store にして許可リストに理由を書く'
  );
}
for (const key of Object.keys(ROUTE_ALLOWLIST)) {
  if (!seenAllowlisted.has(key)) {
    violations.push(`tools/check-session-shared-cache.js: 許可リストの ${key} はもう該当しない。許可リストから外す`);
  }
}

if (violations.length > 0) {
  console.error(
    [
      'ログイン状態（Set-Cookie）が CDN の共有キャッシュに載る形がある。',
      'CloudFront はキャッシュキーにクッキーを入れず、Set-Cookie ごと別人に返す（CLAUDE.md「共有キャッシュとセッション」）。',
      ...violations,
    ].join('\n')
  );
  process.exit(1);
}

console.log('session shared-cache check passed');
