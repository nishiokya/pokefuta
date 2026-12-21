// 外部に配るリンクだけに付与。貼り付け先が分からない共有は SNS と断定しない。
import { isTripStyle } from '../trip-style';
const channels = { x: 'social', line: 'social', native: 'share', copy: 'share' } as const;
const paths = {
  trip_card: /^\/trips\/[^/]+$/,
  upload_complete: /^\/p\/[^/]+$/,
  bulk_upload_complete: /^\/p\/[^/]+$/,
  photo_detail: /^\/p\/[^/]+$/,
  stamp_book: /^\/users\/[^/]+$/,
  prefecture_card: /^\/users\/[^/]+\/prefectures\/[^/]+$/,
  year_recap_2026: /^\/users\/[^/]+\/recap\/2026$/,
  trip_day: /^\/users\/[^/]+\/trips\/\d{4}-\d{2}-\d{2}$/,
  design_manhole_submit_complete: /^\/design-manholes(?:\/[^/]+)?$/,
  design_detail: /^\/design-manholes\/[^/]+$/,
};
export type ShareChannel = keyof typeof channels;
export type ShareCampaign = keyof typeof paths;

export function socialCampaignUrl(pageUrl: string, channel: ShareChannel, campaign: ShareCampaign, template?: unknown): string {
  const url = new URL(pageUrl);
  url.searchParams.delete('from');
  url.searchParams.delete('pref');
  url.searchParams.delete('_gl');
  url.searchParams.set('utm_source', channel);
  url.searchParams.set('utm_medium', channels[channel]);
  url.searchParams.set('utm_campaign', campaign);
  if (campaign === 'trip_card' && isTripStyle(template)) url.searchParams.set('utm_content', template);
  return url.toString();
}

export function socialReferral(pathname: string, search: string) {
  const params = new URLSearchParams(search);
  const channel = params.get('utm_source') as ShareChannel | null;
  const campaign = params.get('utm_campaign') as ShareCampaign | null;
  if (params.has('from') || !channel || !campaign ||
      !Object.prototype.hasOwnProperty.call(channels, channel) ||
      !Object.prototype.hasOwnProperty.call(paths, campaign) ||
      params.get('utm_medium') !== channels[channel] ||
      !paths[campaign].test(pathname.replace(/\/$/, ''))) return null;
  const template = params.get('utm_content');
  return { share_channel: channel, share_campaign: campaign,
    ...(campaign === 'trip_card' && isTripStyle(template) ? { trip_template: template } : {}) };
}
