import assert from 'node:assert/strict';
import test from 'node:test';
import { socialCampaignUrl, socialReferral, type ShareCampaign } from '../src/lib/analytics/social-referral';
import { publicUploadPhotoId } from '../src/lib/share';

const routes: Record<ShareCampaign, string> = {
  trip_card: '/trips/example',
  upload_complete: '/p/one',
  bulk_upload_complete: '/p/two',
  photo_detail: '/p/photo',
  stamp_book: '/users/example',
  prefecture_card: '/users/example/prefectures/宮城県',
  year_recap_2026: '/users/example/recap/2026',
  trip_day: '/users/example/trips/2026-12-19',
  design_detail: '/design-manholes/one',
  design_manhole_submit_complete: '/design-manholes/two',
};

for (const campaign of Object.keys(routes) as ShareCampaign[]) {
  test(campaign + ' の外部共有を着地で識別し、図鑑流入とは分離する', () => {
    for (const channel of ['x', 'line', 'native', 'copy'] as const) {
      const target = 'https://pokefuta.com' + routes[campaign] + '?from=data&pref=miyagi&_gl=old&v=2';
      const url = new URL(socialCampaignUrl(target, channel, campaign));
      assert.equal(url.searchParams.get('v'), '2');
      for (const k of ['from', 'pref', '_gl']) assert.equal(url.searchParams.has(k), false);
      assert.equal(url.searchParams.get('utm_medium'), ['x', 'line'].includes(channel) ? 'social' : 'share');
      assert.deepEqual(socialReferral(url.pathname, url.search), { share_channel: channel, share_campaign: campaign });
      assert.equal(socialReferral('/upload', url.search), null);
      assert.equal(socialReferral(url.pathname, url.search + '&from=data'), null);
    }
  });
}

test('任意のUTMや不一致の媒体を共有に数えない', () => {
  const query = '?utm_source=x&utm_medium=social&utm_campaign=photo_detail';
  for (const bad of ['', '?from=data', query.replace('social', 'email'), query.replace('photo_detail', 'constructor'),
    query.replace('source=x', 'source=unknown'), query.replace('photo_detail', 'stamp_book')]) {
    assert.equal(socialReferral('/p/id', bad), null);
  }
});

test('APIが公開を確定した写真のみ共有対象にする', () => {
  for (const value of [false, undefined, null, 'false', 'true', 1]) {
    assert.equal(publicUploadPhotoId({ visit_is_public: value, image: { id: 'abc' } }), undefined);
  }
  for (const id of ['', ' ', null, undefined, 123]) {
    assert.equal(publicUploadPhotoId({ visit_is_public: true, image: { id } }), undefined);
  }
  assert.equal(publicUploadPhotoId({ visit_is_public: true, image: { id: 'abc' } }), 'abc');
});

test('trip_day は日付の旅カードページだけで着地とみなす', () => {
  assert.equal(socialReferral('/users/u1/trips/latest', '?utm_source=x&utm_medium=social&utm_campaign=trip_day'), null);
});

test('写真選択カードの流入だけに許可したテンプレート名を付ける', () => {
  const url = new URL(socialCampaignUrl('https://pokefuta.com/trips/abc', 'line', 'trip_card', 'diary'));
  assert.deepEqual(socialReferral(url.pathname, url.search), {
    share_channel: 'line', share_campaign: 'trip_card', trip_template: 'diary',
  });
  url.searchParams.set('utm_content', 'unknown');
  assert.equal(socialReferral(url.pathname, url.search)?.trip_template, undefined);
  assert.equal(new URL(socialCampaignUrl('https://pokefuta.com/p/abc', 'line', 'photo_detail', 'journal')).searchParams.has('utm_content'), false);
});
