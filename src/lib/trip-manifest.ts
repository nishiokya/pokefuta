import { createHash } from 'node:crypto';
import type { TripSelection } from './trip-card';

// 所有者と内容が同じなら同じ公開リンクにする。オブジェクトのキーの順序には依存しない。
export function tripManifestId(owner: string, input: TripSelection) {
  const content = ['trip-v1', owner, input.ids, input.dates, input.template ?? 'archive',
    input.format ?? 'wide', input.title ?? ''];
  const hex = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}
