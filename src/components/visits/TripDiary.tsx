'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Manhole } from '@/types/database';
import TripCardPicker from '@/components/visits/TripCardPicker';
import { publicTripDays, tripDay } from '@/lib/trip-day';
import VisitPhotoCard from '@/components/VisitPhotoCard';
import VisitVisibilityModal from '@/components/VisitVisibilityModal';
import { useAnalytics } from '@/lib/hooks/useAnalytics';
import { updateVisitVisibility, publishAllPrivateVisits, showVisibilityToast, PRIVATE_VISIBILITY_NOTICE, PRIVATE_VISIBILITY_NOTICE_MS } from '@/lib/visit-visibility';
import { EyeOff } from 'lucide-react';
import { manholeHeadingPlace } from '@/lib/manhole-label';
import { countTripStops, listTripVisits, tripCountLabel, tripMonthAnchor } from '@/lib/trip-activity';

/**
 * スタンプ帳の「旅の記録」（/visits/trip）の本文。訪問を月ごとに並べ、公開/非公開をここで切り替える。
 *
 * 以前は単独ページのマイ旅（/my-trip）だった。プロフィールカードと達成率のヘッダーが
 * スタンプ帳と二重になっていたので、中身（非公開バナーと月別の一覧）だけをここに移した。
 * 訪問一覧はページが1回だけ取って渡す（月ごとの活動 TripActivity と同じものを使う）。
 * 公開切り替えはこの部品の中で持つ。
 */

export type JourneyVisit = {
  id: string;
  manhole_id: number | null;
  manhole?: Pick<Manhole, 'id' | 'prefecture' | 'municipality' | 'building' | 'title' | 'pokemons' | 'titles' | 'hashtags' | 'title_tags'> & { city?: string } | null;
  shot_at: string;
  display_name?: string | null;
  is_public?: boolean;
  photos: Array<{ id: string; thumbnail_url?: string; ai_tags?: { plush?: boolean } | null; is_landscape?: boolean }>;
};

const getMunicipality = (manhole?: JourneyVisit['manhole']) =>
  manhole?.city || manhole?.municipality || '場所未設定';

const getManholeTags = (manhole?: JourneyVisit['manhole'], max = 2): string[] => {
  if (!manhole) return [];
  const tags: string[] = [];
  const titles = Array.isArray(manhole.titles) ? manhole.titles : [];
  [...titles]
    .sort((a: any, b: any) => (b.priority ?? 0) - (a.priority ?? 0))
    .forEach((t: any) => { if (t.label && !tags.includes(t.label)) tags.push(t.label); });
  (Array.isArray(manhole.pokemons) ? manhole.pokemons : [])
    .forEach((p) => { if (!tags.includes(p)) tags.push(p); });
  return tags.slice(0, max);
};

export default function TripDiary({ initialVisits }: { initialVisits: JourneyVisit[] }) {
  const [visits, setVisits] = useState<JourneyVisit[]>(initialVisits);
  const [showPrivateOnly, setShowPrivateOnly] = useState(false);
  const [unpublishModalVisitId, setUnpublishModalVisitId] = useState<string | null>(null);
  const [visibilitySavingVisitId, setVisibilitySavingVisitId] = useState<string | null>(null);
  // 一括公開は「押す → 確認 → 実行」の2段。件数が大きい操作なので、単体の公開
  // （望ましい操作なので即時）とは分けて、取り消せる余地を1タップぶん残す。
  const [bulkPublishConfirming, setBulkPublishConfirming] = useState(false);
  const [bulkPublishing, setBulkPublishing] = useState(false);
  const { trackVisitVisibilityChange, trackPrivateVisitsBannerClick } = useAnalytics();

  // 公開・非公開は投稿ごとなので、ここは場所の数でなく投稿の数
  const privateCount = useMemo(
    () => visits.filter((v) => v.is_public === false).length,
    [visits]
  );

  // 月ごとの活動（TripActivity）のマスは全記録の月へリンクしている。非公開だけに絞っていて
  // その月が一覧に無いときは、絞り込みを外してから飛ぶ（そのままだと URL の # だけ変わって何も起きない）
  const pendingAnchorRef = useRef<string | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[href^="#trip-"]');
      if (!link) return;
      const id = link.getAttribute('href')!.slice(1);
      if (document.getElementById(id)) return;
      e.preventDefault();
      pendingAnchorRef.current = id;
      setShowPrivateOnly(false);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  // 公開/非公開の切り替え。楽観更新し、失敗したら元に戻す。
  const applyVisitVisibility = async (visitId: string, nextIsPublic: boolean) => {
    setVisibilitySavingVisitId(visitId);
    const setLocal = (value: boolean) =>
      setVisits((prev) =>
        prev.map((v) => (v.id === visitId ? { ...v, is_public: value } : v))
      );

    setLocal(nextIsPublic);
    const ok = await updateVisitVisibility(visitId, nextIsPublic);

    if (ok) {
      // surface はマイ旅のころの値（my_trip / my_trip_bulk）のまま。同じ画面・同じ操作なので、
      // 名前を変えずに1本の系列として前後を見る（2026-10 に /my-trip → /visits/trip へ移した）
      trackVisitVisibilityChange({ is_public: nextIsPublic, surface: 'my_trip' });
      if (nextIsPublic) {
        showVisibilityToast('公開しました');
      } else {
        showVisibilityToast(PRIVATE_VISIBILITY_NOTICE, true, PRIVATE_VISIBILITY_NOTICE_MS);
      }
    } else {
      setLocal(!nextIsPublic);
      showVisibilityToast('公開設定の変更に失敗しました', false);
    }
    setVisibilitySavingVisitId(null);
  };

  // 非公開の記録をまとめて公開する。楽観更新せず、成功件数を受け取ってから反映する
  // （何件通ったかはサーバ側の実際の UPDATE 件数でしか分からない）。
  const handlePublishAll = async () => {
    if (bulkPublishing) return;
    setBulkPublishing(true);
    const published = await publishAllPrivateVisits();

    if (published === null) {
      showVisibilityToast('公開設定の変更に失敗しました', false);
    } else {
      setVisits((prev) =>
        prev.map((v) => (v.is_public === false ? { ...v, is_public: true } : v))
      );
      trackVisitVisibilityChange({
        is_public: true,
        surface: 'my_trip_bulk',
        visit_count: published,
      });
      showVisibilityToast(`${published}件を公開しました`);
      setShowPrivateOnly(false);
    }

    setBulkPublishing(false);
    setBulkPublishConfirming(false);
  };

  const handleVisibilityToggle = (visitId: string, currentIsPublic: boolean) => {
    if (visibilitySavingVisitId) return;
    // 公開は望ましい操作なので即時。非公開に戻すときだけ、何を失うかを確認する。
    if (currentIsPublic) {
      setUnpublishModalVisitId(visitId);
    } else {
      void applyVisitVisibility(visitId, true);
    }
  };

  // 投稿を全部、月ごとに並べる。同じ蓋・同じ日でもまとめない（1枚ずつ公開設定を変えられるように）
  const visitsByMonth = useMemo(() => {
    const groups = new Map<string, { label: string; anchor: string; visits: JourneyVisit[] }>();
    const source = showPrivateOnly ? visits.filter((v) => v.is_public === false) : visits;
    for (const visit of listTripVisits(source)) {
      const d = new Date(visit.shot_at);
      const anchor = tripMonthAnchor(d.getFullYear(), d.getMonth() + 1);
      const group = groups.get(anchor);
      if (group) group.visits.push(visit);
      else groups.set(anchor, { label: `${d.getFullYear()}年${d.getMonth() + 1}月`, anchor, visits: [visit] });
    }
    return Array.from(groups.values());
  }, [visits, showPrivateOnly]);

  useEffect(() => {
    const id = pendingAnchorRef.current;
    if (!id || showPrivateOnly) return;
    pendingAnchorRef.current = null;
    document.getElementById(id)?.scrollIntoView();
  }, [showPrivateOnly, visitsByMonth]);

  return (
    <div className="space-y-6">
      {/* 非公開の記録があることを知らせるバナー。
          絞り込み中は privateCount が 0 になっても出し続ける（最後の1件を公開した直後に
          「すべての記録を表示」ボタンごと消えて空リストで詰むのを防ぐ）。 */}
      {(privateCount > 0 || showPrivateOnly) && (
        <div className="space-y-3 rounded-[14px] border border-[#e9dfc7] bg-[#fffdf7] p-4 shadow-sm">
          <div className="flex items-start gap-2.5">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#7B63A8]" strokeWidth={2.2} />
            <div className="min-w-0">
              <p className="font-pixelJp text-sm font-bold text-[#7B63A8]">
                {privateCount > 0
                  ? `非公開の記録が${privateCount}件あります`
                  : '非公開の記録はなくなりました'}
              </p>
              <p className="mt-1 font-pixelJp text-xs leading-relaxed text-[#8C6A4A]">
                {privateCount > 0
                  ? '公開すると、みんなのマンホール詳細ページとあなたの公開スタンプ帳に載ります。個人メモは公開されません。'
                  : 'すべての記録が公開されています。'}
              </p>
            </div>
          </div>
          {privateCount > 0 && (
            bulkPublishConfirming ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBulkPublishConfirming(false)}
                  disabled={bulkPublishing}
                  className="rounded-[10px] border border-[#e9dfc7] bg-[#efe6cf] px-4 py-2.5 font-pixelJp text-xs font-bold text-[#4F3828] disabled:opacity-60"
                >
                  やめる
                </button>
                <button
                  type="button"
                  onClick={() => void handlePublishAll()}
                  disabled={bulkPublishing}
                  className="rounded-[10px] border border-[#7B63A8] bg-[#7B63A8] px-4 py-2.5 font-pixelJp text-xs font-bold text-white disabled:opacity-60"
                >
                  {bulkPublishing ? '公開中...' : `${privateCount}件を公開する`}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setBulkPublishConfirming(true)}
                className="w-full rounded-[10px] border border-[#7B63A8] bg-[#7B63A8] px-4 py-2.5 font-pixelJp text-xs font-bold text-white"
              >
                非公開の{privateCount}件をすべて公開する
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => {
              const next = !showPrivateOnly;
              setShowPrivateOnly(next);
              if (next) trackPrivateVisitsBannerClick({ private_count: privateCount });
            }}
            className="w-full rounded-[10px] border border-[#e9dfc7] bg-[#efe6cf] px-4 py-2.5 font-pixelJp text-xs font-bold text-[#4F3828]"
          >
            {showPrivateOnly ? 'すべての記録を表示' : '非公開の記録だけ表示する →'}
          </button>
        </div>
      )}

      {!showPrivateOnly && <TripCardPicker days={publicTripDays(visits)} surface="my_trip"
        choices={visits.flatMap(v => v.is_public === true && v.manhole ? v.photos.map(p => ({
          id: p.id, lid: v.manhole_id ?? undefined, plush: p.ai_tags?.plush === true, day: tripDay(v.shot_at), place: getMunicipality(v.manhole),
        })) : [])} />}
      {/* Monthly diary */}
      {visitsByMonth.length === 0 ? (
        <div className="py-16 text-center">
          <p className="font-pixelJp text-sm text-[#8C6A4A]">まだ訪問記録がありません</p>
          <p className="mt-2 font-pixelJp text-xs text-[#8C6A4A]/70">
            近くのポケふたを探して最初の記録をしよう
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {visitsByMonth.map(({ label, anchor, visits: monthVisits }) => (
            <div key={anchor} id={anchor} className="scroll-mt-20">
              <div className="mb-3 flex items-center gap-2">
                <span className="font-pixelJp text-sm font-bold text-[#4F3828]" style={{ whiteSpace: 'nowrap' }}>
                  {label}
                </span>
                <span className="rounded-full bg-[#e9dfc7] px-2 py-0.5 font-pixelJp text-xs text-[#6A4D36]">
                  {tripCountLabel(countTripStops(monthVisits), monthVisits.length)}
                </span>
                <hr className="flex-1 border-[#e9dfc7]" />
              </div>
              <div className="grid grid-cols-2 gap-[14px] sm:grid-cols-3">
                {monthVisits.map((visit) => {
                  const manholeId = visit.manhole?.id ?? visit.manhole_id;
                  if (!manholeId) return null;
                  const municipality = getMunicipality(visit.manhole);
                  // 詳細ページの h1 と同じ（施設名があれば「〈県〉〈市区町村〉 〈施設名〉のポケふた」）
                  const title = visit.manhole ? manholeHeadingPlace(visit.manhole) : `${municipality}のポケふた`;
                  const d = new Date(visit.shot_at);
                  const dateStr = isNaN(d.getTime()) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
                  return (
                    <VisitPhotoCard
                      key={visit.id}
                      manholeId={manholeId}
                      photoId={visit.photos?.[0]?.id}
                      thumbnailUrl={visit.photos?.[0]?.thumbnail_url}
                      isLandscape={visit.photos?.[0]?.is_landscape}
                      title={title}
                      date={dateStr}
                      posterName={visit.display_name}
                      isPublic={visit.is_public !== false}
                      isVisibilitySaving={visibilitySavingVisitId === visit.id}
                      onToggleVisibility={() =>
                        handleVisibilityToggle(visit.id, visit.is_public !== false)
                      }
                      tags={getManholeTags(visit.manhole, 2)}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <VisitVisibilityModal
        isOpen={unpublishModalVisitId !== null}
        isSaving={visibilitySavingVisitId !== null}
        onCancel={() => setUnpublishModalVisitId(null)}
        onConfirm={async () => {
          const visitId = unpublishModalVisitId;
          if (!visitId) return;
          setUnpublishModalVisitId(null);
          await applyVisitVisibility(visitId, false);
        }}
      />
    </div>
  );
}
