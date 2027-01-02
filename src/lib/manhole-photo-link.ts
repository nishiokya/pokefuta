/**
 * 押した写真を蓋の詳細ページで先頭に出すためのリンク。
 *
 * 写真は `?photo=` ではなく `#photo-<id>` で渡す。`?photo=` は詳細ページの canonical と OGP を
 * 写真ごとに切り替える（共有用）ので、トップから大量に張ると同じ蓋が写真の数だけ別の URL に見える。
 * hash ならサーバにも検索にも届かない。
 */

const PHOTO_HASH_PREFIX = '#photo-';
const PHOTO_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 写真を指す `#photo-<id>`。写真が無い・id の形でないときは空文字 */
export const photoHash = (photoId?: string | null) =>
  photoId && PHOTO_ID_RE.test(photoId) ? `${PHOTO_HASH_PREFIX}${photoId}` : '';

export const manholePhotoHref = (manholeId: number | string, photoId?: string | null) =>
  `/manhole/${manholeId}${photoHash(photoId)}`;

export const photoIdFromHash = (hash: string | null | undefined) => {
  if (!hash?.startsWith(PHOTO_HASH_PREFIX)) return null;
  const id = hash.slice(PHOTO_HASH_PREFIX.length);
  return PHOTO_ID_RE.test(id) ? id.toLowerCase() : null;
};
