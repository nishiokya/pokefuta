// トップの「1万枚以上」は万単位なので、図鑑の日次集計で十分。
// 公開写真だけを使い、失敗しても全件集計の API は呼ばない。
export async function loadHomePublicPosts(fetchImpl: typeof fetch = fetch): Promise<number | null> {
  const base = process.env.NEXT_PUBLIC_POKEFUTA_STATIC_BASE ?? 'https://data.pokefuta.com';
  try {
    const response = await fetchImpl(`${base}/api/site-stats.json`, {
      credentials: 'omit', priority: 'low', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data?.success === true && Number.isSafeInteger(data.public_posts) && data.public_posts >= 0
      ? data.public_posts : null;
  } catch {
    return null;
  }
}

// 一覧には写真の表示とタグに必要な値だけを載せる。判定スコア・画像の寸法などは送らない。
export function homePhoto(photo: { id: string; thumbnail_url: string; is_landscape: boolean; ai_tags: unknown }) {
  const tags = photo.ai_tags && typeof photo.ai_tags === 'object'
    ? photo.ai_tags as Record<string, unknown> : {};
  const labels = ['plush', 'night', 'person', 'snow', 'autumn', 'feet']
    .filter(key => tags[key] === true).map(key => [key, true]);
  return {
    id: photo.id,
    thumbnail_url: photo.thumbnail_url,
    is_landscape: photo.is_landscape,
    ai_tags: {
      ...Object.fromEntries(labels),
      ...(tags.scene === 'landscape' && { scene: 'landscape' }),
      crop: tags.crop,
    },
  };
}
