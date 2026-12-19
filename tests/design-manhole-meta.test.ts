import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDesignManholeMeta, landmarkFromDescription } from '../src/lib/design-manhole-meta.ts';

const SITE = 'ポケふた写真館';
const post = (over: Partial<{ title: string | null; description: string | null; submitter_name: string | null }> = {}) => ({
  title: 'ガンダムマンホール',
  description: '天塩川河川公園',
  submitter_name: null,
  ...over,
});
const teshio = { prefecture: '北海道', city: '天塩町', address: '北海道天塩町新開通四丁目' };

test('都道府県・市区町村と短い説明文（設置場所の名前）を title の括弧に入れる', () => {
  const meta = buildDesignManholeMeta(post(), teshio, SITE);
  assert.equal(meta.title, 'ガンダムマンホール（北海道天塩町・天塩川河川公園） | みんなのデザインマンホール | ポケふた写真館');
  assert.equal(
    meta.description,
    '北海道天塩町の天塩川河川公園にある「ガンダムマンホール」の写真。 住所：北海道天塩町新開通四丁目 みんなで集めるご当地デザインマンホールのコレクションです。'
  );
});

test('題名に市区町村が入っていれば括弧で繰り返さない', () => {
  const meta = buildDesignManholeMeta(
    post({ title: '茨城県筑西市のデザインマンホール', description: null }),
    { prefecture: '茨城県', city: '筑西市' },
    SITE
  );
  assert.equal(meta.title, '茨城県筑西市のデザインマンホール | みんなのデザインマンホール | ポケふた写真館');
  assert.match(meta.description, /^茨城県筑西市にある「茨城県筑西市のデザインマンホール」の写真。/);
});

test('設置場所の名前が無ければ住所の町名で見分ける。区の前の空白は詰め、題名と重複させない', () => {
  assert.equal(
    buildDesignManholeMeta(
      post({ title: '茨城県筑西市のデザインマンホール', description: null }),
      { prefecture: '茨城県', city: '筑西市', address: '茨城県筑西市下岡崎二丁目' },
      SITE
    ).title,
    '茨城県筑西市のデザインマンホール（下岡崎二丁目） | みんなのデザインマンホール | ポケふた写真館'
  );
  assert.equal(
    buildDesignManholeMeta(
      post({ title: '大阪府大阪市', description: null }),
      { prefecture: '大阪府', city: '大阪市　北区', address: '大阪府大阪市北区梅田一丁目' },
      SITE
    ).title,
    '大阪府大阪市（梅田一丁目） | みんなのデザインマンホール | ポケふた写真館'
  );
  assert.equal(
    buildDesignManholeMeta(
      post({ title: '鯱', description: null }),
      { prefecture: '愛知県', city: '名古屋市　北区', address: '愛知県名古屋市北区名城一丁目' },
      SITE
    ).title,
    '鯱（愛知県名古屋市北区名城一丁目） | みんなのデザインマンホール | ポケふた写真館'
  );
});

test('文になっている説明文は括弧に入れず、description に抜粋で残す', () => {
  const meta = buildDesignManholeMeta(
    post({ title: '東海オンエアのマンホール', description: 'ポケふたから比較的近くにある。' }),
    { prefecture: '愛知県', city: '岡崎市' },
    SITE
  );
  assert.equal(meta.title, '東海オンエアのマンホール（愛知県岡崎市） | みんなのデザインマンホール | ポケふた写真館');
  assert.match(meta.description, /写真。 ポケふたから比較的近くにある。 みんなで/);
});

test('スナップショットに載る前（場所が無い）はこれまでの description のまま', () => {
  const meta = buildDesignManholeMeta(post({ description: null, submitter_name: null }), null, SITE);
  assert.equal(meta.title, 'ガンダムマンホール | みんなのデザインマンホール | ポケふた写真館');
  assert.match(meta.description, /^みんなで集めるご当地デザインマンホール。/);
});

test('題名が空ならデザインマンホールと呼ぶ', () => {
  const meta = buildDesignManholeMeta(post({ title: '  ', description: null }), { prefecture: '北海道' }, SITE);
  assert.equal(meta.title, 'デザインマンホール（北海道） | みんなのデザインマンホール | ポケふた写真館');
});

test('設置場所の名前として使う説明文の条件', () => {
  assert.equal(landmarkFromDescription('天塩川河川公園', 'ガンダムマンホール'), '天塩川河川公園');
  assert.equal(landmarkFromDescription('大津市 なぎさ公園 おまつり広場のポケふたから50mくらい', 'x'), null);
  assert.equal(landmarkFromDescription('駅前', '駅前'), null);
  assert.equal(landmarkFromDescription('公園\n入口', 'x'), null);
  assert.equal(landmarkFromDescription(null, 'x'), null);
});
