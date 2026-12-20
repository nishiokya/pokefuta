const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const http = require('node:http');
const { once } = require('node:events');

const ROOT = path.resolve(__dirname, '..');
const FONT_RELATIVE_PATH = path.join('public', 'ogp', 'fonts', 'NotoSansCJKjp-Bold.otf');
const FONT_PATH = path.resolve(ROOT, FONT_RELATIVE_PATH);
const BUILD_FONT_PATH = path.resolve(ROOT, '.next', FONT_RELATIVE_PATH);
const BUILT_ROUTE_PATH = path.join(
  ROOT,
  '.next',
  'server',
  'app',
  'manhole',
  '[id]',
  'opengraph-image',
  'route.js'
);
const SOURCE_TEMPLATE_PATH = path.join(ROOT, 'src', 'lib', 'pokefuta-ogp-template.ts');
const SVG_TEMPLATE_PATH = path.join(ROOT, 'public', 'ogp', 'pokefuta_ogp_template.svg');
const MOSAIC_RELATIVE_PATH = path.join('public', 'ogp', 'manhole-photo-mosaic-left-600x630.webp');
const MOSAIC_PATH = path.join(ROOT, MOSAIC_RELATIVE_PATH);
const MOSAIC_BUILD_PATH = path.join(ROOT, '.next', MOSAIC_RELATIVE_PATH);
const NEXT_CONFIG_PATH = path.join(ROOT, 'next.config.js');
const RECAP_FALLBACK_PATH = path.join('public', 'ogp', 'site-card-20261124.jpg');


function fail(message) {
  console.error(`[verify:ogp-linux] ${message}`);
  process.exit(1);
}

function pass(message) {
  console.log(`[verify:ogp-linux] ${message}`);
}

function findFiles(startDir, fileName, results = []) {
  if (!fs.existsSync(startDir)) return results;

  for (const entry of fs.readdirSync(startDir, { withFileTypes: true })) {
    const fullPath = path.join(startDir, entry.name);
    if (entry.isDirectory()) {
      findFiles(fullPath, fileName, results);
    } else if (entry.isFile() && entry.name === fileName) {
      results.push(fullPath);
    }
  }

  return results;
}

function readRequired(filePath) {
  if (!fs.existsSync(filePath)) fail(`Missing required file: ${filePath}`);
  return fs.readFileSync(filePath, 'utf8');
}

async function verifyJapaneseTextPixels() {
  const rendered = await sharp({
    text: {
      text: '<span foreground="#3A2C22" font_desc="Noto Sans CJK JP 64">刈谷市のポケふた</span>',
      font: 'Noto Sans CJK JP',
      fontfile: FONT_PATH,
      width: 760,
      height: 110,
      rgba: true,
    },
  })
    .png()
    .toBuffer();

  const { data, info } = await sharp(rendered)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let opaquePixels = 0;
  for (let index = 3; index < data.length; index += info.channels) {
    if (data[index] > 0) opaquePixels += 1;
  }

  if (opaquePixels < 1000) {
    fail(`Japanese text appears blank; opaque pixel count was ${opaquePixels}`);
  }

  pass(`Japanese text rendered on Linux via sharp fontfile; opaque pixels=${opaquePixels}`);
}

async function verifyRecapFallback() {
  const nextConfig = readRequired(NEXT_CONFIG_PATH);
  for (const route of ['/users/[userId]/recap/2026/opengraph-image', '/users/[userId]/trips/[day]/opengraph-image']) {
    const trace = nextConfig.split(`'${route}': [`)[1]?.split('],')[0];
    if (!trace?.includes('site-card-20261124.jpg')) {
      fail(`Recap fallback image is missing from outputFileTracingIncludes for ${route}`);
    }
  }
  const fallbackImage = fs.readFileSync(path.join(ROOT, '.next', RECAP_FALLBACK_PATH));
  const { width, height, format } = await sharp(fallbackImage).metadata();
  if (format !== 'jpeg' || width !== 1200 || height !== 630) {
    fail('Year recap fallback image must be a 1200×630 JPEG');
  }

  async function checkResponse(response, failure) {
    if (
      response.status !== 200 ||
      response.headers.get('Content-Type') !== 'image/jpeg' ||
      response.headers.get('Cache-Control') !== 'public, max-age=60' ||
      !Buffer.from(await response.arrayBuffer()).equals(fallbackImage)
    ) {
      fail(`Year recap did not return its short-lived fallback image during ${failure}`);
    }
  }

  const originalFetch = global.fetch;
  const originalReadFile = fs.promises.readFile;
  let simulateDbFailure = true;
  let simulateMissingFont = false;
  let fontRead = false;
  // Next.js のビルド内部APIに依存せず、実際のHTTPルートを検証する。
  const app = require('next')({ dev: false, dir: ROOT, hostname: '127.0.0.1' });
  const server = http.createServer(app.getRequestHandler());
  try {
    // 本番DBに接続せず、公開プロフィールと訪問の応答を再現する。
    global.fetch = async (input, options) => {
      const url = new URL(typeof input === 'string' ? input : input.url || input);
      if (url.origin === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin) {
        if (simulateDbFailure) throw new Error('Simulated Supabase outage');
        if (url.pathname.endsWith('/rpc/get_public_profile')) return Response.json([{ display_name: 'fixture' }]);
        if (url.pathname.endsWith('/public_user_visit_card')) {
          return Response.json([{
            manhole_id: 1, manhole_prefecture: '宮城県', manhole_pokemons: ['ラプラス'], latest_photo_id: null,
          }]);
        }
        throw new Error('Unexpected Supabase request in recap verification');
      }
      return originalFetch(input, options);
    };
    fs.promises.readFile = async (file, ...args) => {
      if (simulateMissingFont && String(file).endsWith('NotoSansCJKjp-Bold.otf')) {
        fontRead = true;
        throw new Error('Simulated missing font');
      }
      return originalReadFile(file, ...args);
    };
    await app.prepare();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const request = (userId, path = 'recap/2026') => originalFetch(
      `http://127.0.0.1:${server.address().port}/users/${userId}/${path}/opengraph-image`,
      { signal: AbortSignal.timeout(15000) }
    );
    await checkResponse(await request('00000000-0000-0000-0000-000000000001'), 'a DB outage');

    await checkResponse(await request('00000000-0000-0000-0000-000000000003', 'trips/2026-12-19'), 'a daily trip DB outage');

    simulateDbFailure = false;
    simulateMissingFont = true;
    await checkResponse(await request('00000000-0000-0000-0000-000000000002'), 'a missing font');
    if (!fontRead) fail('Missing-font verification did not reach the font read');

    fontRead = false;
    await checkResponse(await request('00000000-0000-0000-0000-000000000004', 'trips/2026-12-19'), 'a daily trip missing font');
    if (!fontRead) fail('Daily trip missing-font verification did not reach the font read');

    simulateMissingFont = false;
    const normalTrip = await request('00000000-0000-0000-0000-000000000005', 'trips/2026-12-19');
    if (normalTrip.status !== 200 || normalTrip.headers.get('Content-Type') !== 'image/png') {
      fail('Daily trip must return its normal PNG when DB and font are available');
    }
    const tripImage = await sharp(Buffer.from(await normalTrip.arrayBuffer())).metadata();
    if (tripImage.width !== 1200 || tripImage.height !== 630) fail('Daily trip PNG has incorrect dimensions');

    const invalidDay = await request('00000000-0000-0000-0000-000000000005', 'trips/2026-02-30');
    if (invalidDay.status !== 404) fail('Invalid trip day must still return 404');
    const missing = await request('invalid');
    if (missing.status !== 404) fail('Invalid recap user ID must still return 404');
    pass('Year and daily trip cards return short-lived JPEGs on DB or font failure, render PNGs normally and preserve 404 responses');
  } finally {
    global.fetch = originalFetch;
    fs.promises.readFile = originalReadFile;
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await app.close();
  }
}

async function main() {
  if (process.platform !== 'linux') {
    fail(`This check is only valid on Linux. Current platform: ${process.platform}`);
  }

  const buildOutputFonts = findFiles(path.join(ROOT, '.next'), 'NotoSansCJKjp-Bold.otf');
  if (buildOutputFonts.length === 0) {
    fail('NotoSansCJKjp-Bold.otf was not found in .next build output');
  }
  pass(`Font included in build output: ${buildOutputFonts.map((p) => path.relative(ROOT, p)).join(', ')}`);

  if (!fs.existsSync(FONT_PATH)) {
    fail(`Runtime absolute font path does not exist: ${FONT_PATH}`);
  }
  pass(`Runtime absolute font path exists: ${FONT_PATH}`);

  if (!fs.existsSync(BUILD_FONT_PATH)) {
    fail(`Build-output runtime font path does not exist: ${BUILD_FONT_PATH}`);
  }
  pass(`Build-output runtime font path exists: ${BUILD_FONT_PATH}`);

  const sourceTemplate = readRequired(SOURCE_TEMPLATE_PATH);
  if (!sourceTemplate.includes('fontfile: OGP_FONT_PATH')) {
    fail('sharp text overlay is not passing the absolute OGP font path as fontfile');
  }
  if (!sourceTemplate.includes('path.resolve(cwd, relativePath)')) {
    fail('OGP font path is not resolved as an absolute path from process.cwd()');
  }
  pass('sharp text overlay uses an absolute fontfile path');

  // outputFileTracingIncludes から漏れると、.next/public へのコピーは通るのに
  // トレース済みの成果物にアセットが同梱されず、本番だけカードが落ちる。
  // 2026-09-06 に旧背景PNGを消した際、この一覧の更新が漏れていた。
  const nextConfig = readRequired(NEXT_CONFIG_PATH);
  if (nextConfig.includes('pokefuta_ogp_background_1200x630.png')) {
    fail('next.config.js still references the deleted OGP background asset');
  }
  pass('next.config.js does not reference the deleted OGP background asset');

  const CARD_ROUTES = [
    '/opengraph-image',
    '/manhole/[id]/opengraph-image',
    '/share/photo/[photoId]/opengraph-image',
    '/p/[photoId]/opengraph-image',
    '/design-manholes/[id]/opengraph-image',
  ];
  for (const route of CARD_ROUTES) {
    const block = nextConfig.split(`'${route}'`)[1];
    if (!block) fail(`next.config.js has no outputFileTracingIncludes entry for ${route}`);
    const listed = block.split(']')[0];
    if (!listed.includes('manhole-photo-mosaic-left-600x630.webp')) {
      fail(`next.config.js does not trace the baked mosaic for ${route}`);
    }
    if (!listed.includes('pokefuta_ogp_template.svg')) {
      fail(`next.config.js does not trace the OGP template for ${route}`);
    }
  }
  pass(`next.config.js traces the template and mosaic for ${CARD_ROUTES.length} card routes`);

  // 左面のモザイクは焼き込み済みの固定アセット。これが build 出力に無いと
  // 実行時にカードの左半分が落ちる（写真を集め直す実装にはしない）。
  if (!fs.existsSync(MOSAIC_PATH)) {
    fail(`Missing baked mosaic asset: ${MOSAIC_PATH}. Run: node tools/build-ogp-mosaic.js`);
  }
  pass(`Baked mosaic present: ${path.relative(ROOT, MOSAIC_PATH)}`);

  if (!fs.existsSync(MOSAIC_BUILD_PATH)) {
    fail(`Baked mosaic missing from build output: ${MOSAIC_BUILD_PATH}`);
  }
  pass(`Baked mosaic included in build output: ${path.relative(ROOT, MOSAIC_BUILD_PATH)}`);

  const svgTemplate = readRequired(SVG_TEMPLATE_PATH);
  if (svgTemplate.includes('@font-face')) {
    fail('SVG template still contains @font-face');
  }
  pass('SVG template does not contain @font-face');

  // ここは素の includes のまま厳格に保つ。ルール形(@font-face {)だけを見に行くと
  // @font-face/**/{...} やエスケープされた改行を挟む書き方を見逃すため。
  // ガード側(pokefuta-ogp-template.ts)は正規表現エスケープでこのトークンの literal を
  // 出さないようにしてあるので、ここで引っかかるのは実際に混入したときだけ。
  const builtRoute = readRequired(BUILT_ROUTE_PATH);
  if (builtRoute.includes('@font-face')) {
    fail('Built OGP route still contains @font-face');
  }
  pass('Built OGP route does not contain @font-face');

  await verifyJapaneseTextPixels();
  await verifyRecapFallback();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
