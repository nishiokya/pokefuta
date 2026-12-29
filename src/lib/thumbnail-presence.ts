// 読み取り権限・公開状態は呼び出し元が毎回確認する。
// UUID ベースの不変キーだけを短時間記憶し、署名 URL やユーザー情報は残さない。
const TTL_MS = 60 * 60 * 1000;
const MAX_KEYS = 2048;

export function createThumbnailLookup() {
  const confirmed = new Map<string, number>();
  const pending = new Map<string, Promise<boolean>>();
  return async (derivedKey: string, recordedKey: string | null, exists: (key: string) => Promise<boolean>) => {
    // DB の値を署名先に流用しない。元写真から導いたキーとの完全一致のみ信頼する。
    if (recordedKey === derivedKey || (confirmed.get(derivedKey) ?? 0) > Date.now()) return true;
    const request = pending.get(derivedKey);
    if (request) return request;
    const check = exists(derivedKey).then(found => {
      if (found) {
        confirmed.delete(derivedKey);
        if (confirmed.size >= MAX_KEYS) confirmed.delete(confirmed.keys().next().value!);
        confirmed.set(derivedKey, Date.now() + TTL_MS);
      }
      return found;
    }).finally(() => pending.delete(derivedKey));
    pending.set(derivedKey, check);
    return check;
  };
}

export const hasThumbnail = createThumbnailLookup();
