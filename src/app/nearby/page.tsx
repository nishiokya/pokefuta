'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Stamp,
} from 'lucide-react';
import { Manhole } from '@/types/database';
import PCShell from '@/components/PCShell';
import VisitPhotoCard from '@/components/VisitPhotoCard';
import { fetchAllManholes } from '@/lib/manhole-list-client';
import { createBrowserClient } from '@/lib/supabase/client';
import { useAnalytics } from '@/lib/hooks/useAnalytics';
import { pageTitle } from '@/lib/constants';
import { PhraseText } from '@/components/PhraseText';
import { manholeHeadingPlace } from '@/lib/manhole-label';
import type { CoverPhoto } from '@/lib/manhole-cover-photos';
import { fetchCoverPhotos } from '@/lib/manhole-cover-photos-client';
import { matchesManholeQuery } from '@/lib/manhole-search';
import { calculateDistance } from '@/lib/location';

interface ManholeWithDistance extends Manhole {
  distance?: number;
  visit?: {
    id: string;
    shot_at: string;
    photos: Array<{
      id: string;
      url?: string;
      /** /api/photo/<id>?size=small。一覧のサムネはこちらを使う */
      thumbnail_url?: string;
      is_landscape?: boolean;
    }>;
  };
  /** 自分の訪問に写真が無い蓋に出す、公開写真からの代表1枚（/api/manholes/cover-photos） */
  cover_photo?: CoverPhoto;
}

type OwnVisit = NonNullable<ManholeWithDistance['visit']>;

/**
 * 検索語が無いときに近い順に並べる蓋の数。
 *
 * 以前は「近く」「一覧」の2タブと半径スライダー（1〜100km）があった。半径は全件読み込み済みの結果を
 * 切るだけで読み込む量は減らず、触った人は1割未満（2026-12 の GA4）。現地で件数を合わせ直す手間に
 * なっていたので、全件を近い順に並べて検索語で絞る1本の一覧にした。
 * `?tab=unvisited` の古いリンクは「未訪問だけ」で開く。`?tab=all` は無視する（同じ一覧）。
 */
const NEARBY_DISPLAY_LIMIT = 50;

/** 検索語の入力が止まってから `search` を送るまでの時間。1文字ごとに送らない */
const SEARCH_TRACK_DELAY_MS = 1200;

/**
 * 現在地が取れなかった理由。GeolocationPositionError の code に対応する（unsupported はブラウザに機能が無い）。
 * 以前は理由を問わず日本の中心（長野あたり）の既定位置で探していて、関係のない蓋が「近く」として並んでいた。
 * 今は取れなかった理由と直し方を出し、一覧は「最近写真が投稿されたポケふた（新しい順）」に替える。
 */
type LocationFailure = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

const LOCATION_FAILURE_CODES: Record<number, LocationFailure> = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };

/** 許可の確認に答えないまま待つ上限。これを過ぎたら新しい順の一覧を出す（取得の timeout 15秒より長く） */
const GEOLOCATION_DEADLINE_MS = 20000;

/** 位置情報が取れないときに並べる、最近写真が投稿された蓋の数 */
const RECENT_DISPLAY_LIMIT = 30;

type Platform = 'ios-safari' | 'ios-other' | 'android' | 'other';

/**
 * 端末とブラウザの種類。直し方の手順を出し分けるだけに使う（分からなければ両方出す）。
 * iPadOS の Safari は Mac と同じ UA を名乗るので、タッチ対応で見分ける。
 * iPhone の Chrome / Firefox / Edge は、Safari の設定を変えても位置情報が使えるようにならない
 * （アプリごとの位置情報の許可を見る）ので、Safari と分ける（#330 の Copilot レビュー）。
 */
function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? 'ios-other' : 'ios-safari';
  }
  if (/Android/.test(ua)) return 'android';
  return 'other';
}

export default function NearbyPage() {
  const [allManholes, setAllManholes] = useState<ManholeWithDistance[]>([]);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [allLoading, setAllLoading] = useState(true);
  const [locationFailure, setLocationFailure] = useState<LocationFailure | null>(null);
  // 位置情報が取れないときの一覧（最近写真が投稿された蓋の id、新しい順）。null は未取得
  const [recentManholeIds, setRecentManholeIds] = useState<number[] | null>(null);
  const recentRequestedRef = useRef(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [unvisitedOnly, setUnvisitedOnly] = useState(false);
  const [query, setQuery] = useState('');
  const { trackNearbyOpen, trackGeolocationEnable, trackSearch } = useAnalytics();
  // 現在地の取得の通し番号。「現在地を更新」を続けて押すと応答が逆順に届くことがあり、
  // 古い成功（や既定の中心での失敗）が後から勝っていた（#322 の Codex レビュー）
  const geolocationSeqRef = useRef(0);
  // 現在地の取得待ちか（締め切りのタイマーが、取得済みのときに失敗扱いしないため）
  const geolocationPendingRef = useRef(false);
  // 現在地の取得の締め切り（GEOLOCATION_DEADLINE_MS）のタイマー
  const geolocationDeadlineRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(geolocationDeadlineRef.current), []);
  const uploadHref = isLoggedIn ? '/upload' : '/login?redirect=/upload';
  // 自分の訪問は1回だけ取る
  const ownVisitsRef = useRef<Promise<Map<number, OwnVisit>> | null>(null);

  /**
   * 自分の訪問を蓋ごとに1件。写真のある訪問を優先し、その中で新しいもの。
   *
   * ログインしていないときは取らない。/api/visits はログアウト中だと全員の公開訪問を返すので、
   * 以前は他人の訪問日が「訪問 〇〇」と出ていた。
   * 件数は全件（100件で切ると、それより古い訪問の蓋が未訪問扱いになる）。
   */
  const loadOwnVisits = () => {
    ownVisitsRef.current ??= (async () => {
      const byManholeId = new Map<number, OwnVisit>();
      try {
        const supabase = createBrowserClient();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) return byManholeId;

        // 蓋ごとの訪問とサムネだけ要るので、写真の id までの軽い形で読む（/api/visits の view=stamps）
        const response = await fetch('/api/visits?view=stamps&limit=10000');
        if (!response.ok) return byManholeId;
        const data = await response.json();
        if (!data.success || !Array.isArray(data.visits)) return byManholeId;

        data.visits.forEach((visit: any) => {
          if (!visit.manhole_id) return;
          const existing = byManholeId.get(visit.manhole_id);
          const hasPhoto = (visit.photos?.length ?? 0) > 0;
          const existingHasPhoto = (existing?.photos?.length ?? 0) > 0;
          if (
            !existing ||
            (hasPhoto && !existingHasPhoto) ||
            (hasPhoto === existingHasPhoto && new Date(visit.shot_at) > new Date(existing.shot_at))
          ) {
            byManholeId.set(visit.manhole_id, visit);
          }
        });
      } catch (error) {
        console.error('Failed to load own visits:', error);
      }
      return byManholeId;
    })();
    return ownVisitsRef.current;
  };

  /**
   * 自分の写真が無い蓋に、公開写真から代表1枚を付ける。失敗した分はプレースホルダーのまま出す。
   * 全件（約500）なので API の上限（100件）ごとに分けて取る。
   */
  const attachCoverPhotos = async (manholes: ManholeWithDistance[]) => {
    const ids = manholes.filter((m) => !m.visit?.photos?.length).map((m) => m.id);
    const { photos } = await fetchCoverPhotos(ids);
    return manholes.map((m) => (photos[m.id] ? { ...m, cover_photo: photos[m.id] } : m));
  };

  useEffect(() => {
    document.title = pageTitle('ポケふたを探す');
    trackNearbyOpen();

    const tab = new URLSearchParams(window.location.search).get('tab');
    loadAllManholes();

    (async () => {
      let loggedIn = false;
      try {
        const supabase = createBrowserClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        loggedIn = Boolean(session?.user);
        setIsLoggedIn(loggedIn);
      } catch {
        setIsLoggedIn(false);
      } finally {
        setSessionChecked(true);
      }

      if (tab === 'unvisited' && loggedIn) setUnvisitedOnly(true);

      locateUser();
    })();
  }, []);

  // 設定で位置情報を許可し直したら、ページを開き直さなくても探し直す（Permissions API が無い端末は「もう一度試す」で）
  useEffect(() => {
    if (!locationFailure || typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const onChange = () => {
      if (status?.state === 'granted') locateUser();
    };
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((result) => {
        if (cancelled) return;
        status = result;
        result.addEventListener('change', onChange);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      status?.removeEventListener('change', onChange);
    };
  }, [locationFailure]);

  useEffect(() => {
    if (sessionChecked && !isLoggedIn && unvisitedOnly) {
      setUnvisitedOnly(false);
    }
  }, [unvisitedOnly, isLoggedIn, sessionChecked]);

  const loadAllManholes = async () => {
    try {
      setAllLoading(true);
      const manholesData = await fetchAllManholes();
      if (!manholesData) {
        console.error('Failed to load all manholes');
        setDataError('ポケふたのデータを読み込めませんでした。時間をおいて開き直してください');
        setAllLoading(false);
        return;
      }

      const manholes = manholesData.manholes;

      const visitsByManholeId = await loadOwnVisits();

      const manholesWithVisits = await attachCoverPhotos(
        manholes.map((manhole: any) => ({
          ...manhole,
          visit: visitsByManholeId.get(manhole.id)
        }))
      );

      setAllManholes(manholesWithVisits);
    } catch (error) {
      console.error('Failed to load all manholes:', error);
      setDataError('ポケふたのデータを読み込めませんでした。時間をおいて開き直してください');
    } finally {
      setAllLoading(false);
    }
  };

  /** 現在地を取る。距離は読み込み済みの全件から手元で計算するので、ここではサーバーに問い合わせない */
  const locateUser = () => {
    if (navigator.geolocation) {
      setLoading(true);
      const geolocationSeq = ++geolocationSeqRef.current;
      const isStaleGeolocation = () => geolocationSeq !== geolocationSeqRef.current;
      geolocationPendingRef.current = true;
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (isStaleGeolocation()) return;
          window.clearTimeout(geolocationDeadlineRef.current);
          geolocationPendingRef.current = false;
          setLocationFailure(null);
          trackGeolocationEnable();
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude
          });
          setLoading(false);
        },
        (error) => {
          if (isStaleGeolocation()) return;
          window.clearTimeout(geolocationDeadlineRef.current);
          geolocationPendingRef.current = false;
          console.error('Location unavailable:', error);
          failLocation(LOCATION_FAILURE_CODES[error.code] ?? 'unavailable');
        },
        // 既定は timeout が無限で、端末の位置情報サービスが応答しないと「検索中」のまま終わらなかった
        { timeout: 15000, maximumAge: 60000 }
      );
      // timeout は許可の確認を待つ時間を含まない。確認に答えないままだと「検索中」が終わらないので、
      // こちらでも締め切りを置いて新しい順の一覧を出す。後から許可されて位置が届いたら、そのまま近くを探す
      // （failLocation は geolocationSeq を進めないので、届いた応答は捨てない。#330 の Copilot レビュー）
      window.clearTimeout(geolocationDeadlineRef.current);
      geolocationDeadlineRef.current = window.setTimeout(() => {
        if (!isStaleGeolocation() && geolocationPendingRef.current) failLocation('timeout');
      }, GEOLOCATION_DEADLINE_MS);
    } else {
      failLocation('unsupported');
    }
  };

  /** 現在地が取れなかった。前の結果（別の場所のもの）を消し、新しい順の一覧に替える */
  const failLocation = (failure: LocationFailure) => {
    setLocationFailure(failure);
    setUserLocation(null);
    setLoading(false);
    loadRecentManholes();
  };

  /**
   * 最近写真が投稿された蓋（新しい順）。トップの「最新の投稿」と同じ取り方で、全員の公開訪問を読む
   * （credentials: 'omit'。ログイン中にクッキーを送ると自分の訪問だけが返る）。
   * 蓋の中身（自分の訪問・代表写真）は読み込み済みの allManholes から引く
   */
  const loadRecentManholes = async () => {
    if (recentRequestedRef.current) return;
    recentRequestedRef.current = true;
    try {
      // limit は訪問の数で、蓋の数ではない。同じ蓋への訪問が続くと蓋が足りないので、集まるまで次のページも読む（最大3ページ）
      const ids: number[] = [];
      for (let page = 0; page < 3 && ids.length < RECENT_DISPLAY_LIMIT; page += 1) {
        const response = await fetch(`/api/visits?with_photos=true&limit=100&offset=${page * 100}&order_by=created_at`, { credentials: 'omit' });
        if (!response.ok) throw new Error(`status ${response.status}`);
        const data = await response.json();
        const visits = Array.isArray(data?.visits) ? data.visits : [];
        for (const visit of visits) {
          const id = visit?.manhole_id;
          if (typeof id === 'number' && !ids.includes(id)) ids.push(id);
        }
        if (visits.length < 100) break;
      }
      setRecentManholeIds(ids.slice(0, RECENT_DISPLAY_LIMIT));
    } catch (error) {
      console.error('Failed to load recent manholes:', error);
      recentRequestedRef.current = false;
      setRecentManholeIds([]);
    }
  };

  const formatDistance = (distance: number | undefined): string => {
    if (distance === undefined || isNaN(distance)) {
      return '-';
    }
    if (distance < 1) {
      return `${Math.round(distance * 1000)}m`;
    }
    return `${distance.toFixed(1)}km`;
  };

  const formatDate = (dateString: string): string => {
    const date = new Date(dateString);
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
  };

  // 経路案内は詳細ページの「経路案内」（緑の全幅ボタン）に一本化した。
  // 一覧の全カードに経路ボタンを置くのをやめ、タイル全体を詳細への導線にしている。

  const isUnvisited = (m: ManholeWithDistance) => !m.visit && !m.is_visited;

  // 全件に現在地からの距離を付けて近い順に。座標の無い蓋は後ろへ回す
  const sortedManholes = useMemo(() => {
    if (!userLocation) return allManholes;
    return allManholes
      .map((m) => ({
        ...m,
        distance:
          Number.isFinite(m.latitude) && Number.isFinite(m.longitude)
            ? calculateDistance(userLocation.lat, userLocation.lng, m.latitude!, m.longitude!)
            : undefined,
      }))
      .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  }, [allManholes, userLocation]);

  const trimmedQuery = query.trim();

  // 位置情報が取れず検索語も無いときは、最近写真が投稿された蓋（新しい順）
  const recentManholes = useMemo(() => {
    if (!recentManholeIds) return [];
    const byId = new Map(allManholes.map((m) => [m.id, m]));
    return recentManholeIds.map((id) => byId.get(id)).filter((m): m is ManholeWithDistance => Boolean(m));
  }, [recentManholeIds, allManholes]);
  const showingRecent = !trimmedQuery && Boolean(locationFailure);

  /*
    実際に一覧へ並ぶ配列。検索語があれば全件から一致するものを全部（現在地があれば近い順）、
    無ければ近い順に NEARBY_DISPLAY_LIMIT 件。「未訪問だけ」は件数で切る前に絞る
    （先に切ると、近くの訪問済みの蓋で枠が埋まって未訪問が出てこない）。
  */
  const displayManholes = useMemo(() => {
    const base = trimmedQuery
      ? sortedManholes.filter((m) => matchesManholeQuery(m, trimmedQuery))
      : showingRecent ? recentManholes : sortedManholes;
    const filtered = unvisitedOnly ? base.filter(isUnvisited) : base;
    return trimmedQuery || showingRecent ? filtered : filtered.slice(0, NEARBY_DISPLAY_LIMIT);
  }, [sortedManholes, recentManholes, trimmedQuery, showingRecent, unvisitedOnly]);

  // 検索語の入力が止まったら標準イベント `search` を1回送る（本物のテキスト検索だけに使う。AGENTS.md）
  const searchResultCountRef = useRef(0);
  searchResultCountRef.current = displayManholes.length;
  useEffect(() => {
    if (!trimmedQuery || allLoading) return;
    const timer = window.setTimeout(() => {
      trackSearch(trimmedQuery, searchResultCountRef.current, {
        surface: 'nearby_search',
        has_location: Boolean(userLocation),
      });
    }, SEARCH_TRACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [trimmedQuery, allLoading]);

  const recentLoading = showingRecent && recentManholeIds === null;
  // 検索語があれば現在地を待たずに出す（距離は取れ次第付く）
  const listLoading = allLoading || (!trimmedQuery && (loading || recentLoading));

  const guestNearbyRail = (
    <div className="rounded-[14px] border border-[#e9dfc7] bg-[#fffdf7] p-4 shadow-sm space-y-3">
      <p className="font-bold text-sm text-[#7B63A8]">無料でポケふたスタンプ帳を作れます</p>
      <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 text-xs text-[#6B6B6B]">
        <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-[#B5483C]" />行ったポケふたを記録</span>
        <span className="flex items-center gap-1.5"><Camera className="h-3.5 w-3.5 text-[#B5483C]" />写真で思い出を保存</span>
        <span className="flex items-center gap-1.5"><Navigation className="h-3.5 w-3.5 text-[#B5483C]" />都道府県の達成状況</span>
        <span className="flex items-center gap-1.5"><Search className="h-3.5 w-3.5 text-[#B5483C]" />近くの未訪問を探せる</span>
      </div>
      <Link
        href="/login"
        className="flex items-center justify-center gap-2 rounded-lg bg-[#7B63A8] px-4 py-3 text-sm font-bold text-white shadow-[0_2px_0_#5f55b8] transition hover:bg-[#6A5299]"
      >
        <Stamp className="h-4 w-4" />
        スタンプ帳をはじめる
      </Link>
      <Link
        href="/nearby"
        className="flex items-center justify-center gap-2 rounded-lg border border-[#7B63A8]/30 bg-white px-4 py-2 text-sm font-bold text-[#7B63A8]"
      >
        <MapPin className="h-4 w-4" />
        近くのポケふたを見る
      </Link>
      <p className="text-right text-[11px] text-[#9B9B9B]">地図で探す → data.pokefuta.com</p>
    </div>
  );

  /*
    セッション判定が付くまではゲスト扱いにする（isLoggedIn の初期値が false）。
    判定待ちに undefined を返すと PCShell が1カラムで描いてから2カラムに
    切り替わり、横にもズレる。初回訪問者は実際に未ログインなので、
    ゲスト表示を初期状態にするのが当たっている場合が多い。
  */
  // ログイン時はレールを出さない（以前の「近くのポケふた」の数字の枠と「写真を投稿する」は、
  // 数字が上の検索パネルと、投稿が右下の固定ボタンと重複していた）
  const nearbyRail = isLoggedIn ? undefined : guestNearbyRail;

  return (
    <div className="min-h-content safe-area-body pb-nav-safe bg-[#efe6cf] text-[#2A2A2A]">

      <PCShell className="pb-32 pt-3 lg:pt-6" rail={nearbyRail}>
      <main className="relative px-0 lg:px-0">
        {/*
          判定待ちを「ログイン済み扱い」にすると、未ログインの全アクセスで
          コンパクト見出し → 背の高いゲストヒーロー と入れ替わり、タブと一覧が
          下にずれる。ゲスト側を初期状態にして、判定が付いたときだけ縮める。
        */}
        <section
          className={
            !isLoggedIn
              ? 'relative overflow-hidden rounded-[14px] border border-[#e9dfc7] bg-[#fffdf7] px-4 py-4 shadow-sm sm:px-10 sm:py-10'
              : 'relative'
          }
        >
          <div className="relative max-w-3xl">
            {!isLoggedIn ? (
              <>
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#FFB347]/50 bg-[#FFB347]/20 px-2.5 py-1 text-[11px] font-bold text-[#7B63A8] sm:mb-4 sm:px-3 sm:text-xs">
                  <Stamp className="h-3 w-3" />
                  ポケふたスタンプ帳
                </div>
                {/*
                  max-w-2xl（=588px。ルートの font-size が 14px なので 2xl は 588px）は
                  親の 604px より狭く、収まる幅を自分で削っていた。加えて句で切らないと
                  「…スタンプ／帳に。」と語の途中で割れる。
                */}
                <h1 className="text-2xl font-extrabold leading-tight tracking-normal sm:text-4xl">
                  <PhraseText text="ポケふた巡りを、あなただけのスタンプ帳に。" />
                </h1>
                <p className="mt-2 text-sm font-medium leading-relaxed text-[#4A4A4A] sm:mt-3 sm:text-base">
                  <PhraseText text="旅先で見つけたポケふたを写真と一緒に記録。訪問済みの場所やみんなの投稿写真を見ながら、ポケふた巡りを楽しく残しましょう。" />
                </p>
                <div className="mt-3 flex flex-wrap gap-2 sm:mt-4">
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#7B63A8] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#5f55b8] transition hover:bg-[#6A5299]"
                  >
                    <Stamp className="h-4 w-4" />
                    スタンプ帳をはじめる
                  </Link>
                  <Link
                    href="/nearby"
                    className="inline-flex items-center gap-2 rounded-lg border border-[#7B63A8]/30 bg-white/80 px-4 py-2.5 text-sm font-bold text-[#7B63A8] shadow-sm transition hover:bg-white"
                  >
                    <MapPin className="h-4 w-4" />
                    近くのポケふたを見る
                  </Link>
                </div>
              </>
            ) : (
              /*
                ログイン済みは検索が目的なので、デザインふた一覧と同じ
                「見出し1行＋補足1行」に留める。大きなヒーローは未ログインの
                勧誘用（下の分岐）だけに残す。
              */
              <>
                <h1 className="text-lg font-bold sm:text-xl">ポケふたを探す</h1>
                <p className="mt-1 text-sm text-[#2A2A2A]/70">
                  <PhraseText text="現在地から近い順に。地域名・ポケモン名でも探せます。" />
                </p>
              </>
            )}
          </div>
        </section>

        {/* ヒーロー直下なので、上と同じくゲスト側を初期状態にする */}
        {!isLoggedIn && (
          <div className="mt-4 lg:hidden rounded-[8px] border border-[#7B63A8]/10 bg-white/70 px-4 py-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="font-bold text-sm text-[#7B63A8]">無料でポケふたスタンプ帳を作れます</p>
              <Link
                href="/login"
                className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-[#7B63A8] px-3 py-2 text-xs font-bold text-white shadow-[0_2px_0_#5f55b8] transition hover:bg-[#6A5299]"
              >
                <Stamp className="h-3 w-3" />
                無料ではじめる
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#6B6B6B]">
              <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-[#B5483C]" />行ったポケふたを記録</span>
              <span className="flex items-center gap-1.5"><Camera className="h-3.5 w-3.5 text-[#B5483C]" />写真で思い出を保存</span>
              <span className="flex items-center gap-1.5"><Navigation className="h-3.5 w-3.5 text-[#B5483C]" />都道府県の達成状況</span>
              <span className="flex items-center gap-1.5"><Search className="h-3.5 w-3.5 text-[#B5483C]" />近くの未訪問を探せる</span>
            </div>
            <p className="text-right text-[11px] text-[#9B9B9B]">地図で探す → data.pokefuta.com</p>
          </div>
        )}

        {locationFailure && !trimmedQuery && (
          <LocationHelp failure={locationFailure} onRetry={locateUser} />
        )}

        {dataError && (
          <div className="mt-4 rounded-[8px] border border-red-200 bg-red-50 px-4 py-3 shadow-sm">
            <p className="text-sm font-bold text-red-700">{dataError}</p>
          </div>
        )}

        {/*
          検索欄と絞り込みだけを置く。以前ここにあった《発見・未訪問・範囲・最寄り》の数字、
          半径スライダー、「いまいるのは〜あたり」と県の図鑑リンクは一覧を見れば分かるか
          使われていなかったので外した（2026-12）。
        */}
        <section className="mt-3 rounded-[14px] border border-[#e9dfc7] bg-[#fffdf7] p-3 shadow-sm sm:mt-5 sm:p-4">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#9b917e]" />
            <input
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="地域名・ポケモン名で検索"
              className="min-h-[44px] w-full rounded-[10px] border border-[#e9dfc7] bg-white py-2 pl-10 pr-3 text-sm font-bold outline-none focus:border-[#c47e0f]"
              placeholder="地域名・ポケモン名で検索"
            />
          </label>
          {(isLoggedIn || userLocation) && (
            <div className="mt-2 flex items-center gap-2">
              {/* 未訪問は一覧の絞り込み。押すたびに切り替わり、押されているかは色と aria-pressed で示す */}
              {isLoggedIn && (
                <button
                  type="button"
                  onClick={() => setUnvisitedOnly((v) => !v)}
                  aria-pressed={unvisitedOnly}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[9px] border px-3 text-sm font-bold transition sm:px-4 ${
                    unvisitedOnly
                      ? 'border-[#bf5640] bg-[#bf5640] text-white'
                      : 'border-[#e9dfc7] bg-white text-[#bf5640] hover:bg-[#fdeae2]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] ${
                      unvisitedOnly ? 'border-white bg-white text-[#bf5640]' : 'border-[#bf5640]'
                    }`}
                  >
                    {unvisitedOnly ? '✓' : ''}
                  </span>
                  未訪問だけ
                </button>
              )}
              {/* 現地で歩きながら使うので、開き直さずに現在地を取り直せるようにしておく */}
              {userLocation && (
                <button
                  type="button"
                  onClick={locateUser}
                  disabled={loading}
                  className="ml-auto inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[9px] border border-[#e9dfc7] bg-white px-3 text-xs font-bold text-[#6f6657] shadow-sm transition hover:bg-[#f4ecda] disabled:opacity-60"
                  title="現在地を更新"
                  aria-label="現在地を更新"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">現在地を更新</span>
                </button>
              )}
            </div>
          )}
        </section>

        {listLoading && (
          <div className="flex items-center justify-center py-7 sm:py-10">
            <div className="text-center">
              <div className="font-bold text-[#6f6657]">
                {allLoading ? 'ポケふたを読み込み中' : '現在地を確認中'}<span className="rpg-loading"></span>
              </div>
            </div>
          </div>
        )}

        {!listLoading && (
          <section className="mt-3 sm:mt-5">
            {displayManholes.length > 0 && (
              <h2 className="mb-2 text-sm font-extrabold text-[#2c2a26]">
                {showingRecent
                  ? '最近写真が投稿されたポケふた'
                  : trimmedQuery
                  ? `「${trimmedQuery}」のポケふた ${displayManholes.length}件`
                  : '近くのポケふた'}
                <span className="ml-1 text-xs font-bold text-[#9b917e]">
                  {showingRecent ? '新しい順' : userLocation ? '近い順' : ''}
                </span>
              </h2>
            )}
            {(() => {
              return displayManholes.length === 0 ? (
                <div className="rounded-[14px] border border-[#e9dfc7] bg-[#fffdf7] px-4 py-7 text-center shadow-sm sm:px-5 sm:py-10">
                  <MapPin className="mx-auto mb-2 h-9 w-9 text-[#c9bda4] sm:mb-3 sm:h-10 sm:w-10" />
                  <p className="text-sm font-bold text-[#2c2a26]">
                    {showingRecent
                      ? unvisitedOnly && recentManholes.length > 0
                        ? '最近写真が投稿されたポケふたは、すべて訪問済みです'
                        : '最近写真が投稿されたポケふたを読み込めませんでした'
                      : trimmedQuery
                      ? unvisitedOnly
                        ? `「${trimmedQuery}」に未訪問のポケふたはありません`
                        : `「${trimmedQuery}」に当てはまるポケふたが見つかりませんでした`
                      : unvisitedOnly
                      ? 'すべてのポケふたを訪問済みです'
                      : 'ポケふたを読み込めませんでした'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {displayManholes.map((manhole) => {
                    // 自分の写真を優先し、無ければ公開写真の代表1枚
                    const photo = manhole.visit?.photos?.[0] ?? manhole.cover_photo;
                    const visitedAt = manhole.visit?.shot_at ?? manhole.last_visit ?? undefined;
                    return (
                      <VisitPhotoCard
                        key={manhole.id}
                        manholeId={manhole.id}
                        // スタンプ帳と同じく小サイズを使う。原寸（url）は1枚1.5MB級で、
                        // 一覧に数十枚並べると読み込みが終わらない。
                        thumbnailUrl={photo?.thumbnail_url || (photo && 'url' in photo ? photo.url : undefined)}
                        isLandscape={photo?.is_landscape}
                        // 見出しは詳細ページの h1 と同じ（施設名があれば「〈県〉〈市区町村〉 〈施設名〉のポケふた」）。
                        title={manholeHeadingPlace(manhole)}
                        date={`#${manhole.id}`}
                        // 施設名は見出しに入ったので、ここは訪問日だけ。VisitPhotoCard 側で省略記号付きに切り詰まる。
                        posterName={visitedAt ? `訪問 ${formatDate(visitedAt)}` : undefined}
                        tags={(manhole.pokemons || []).slice(0, 2)}
                        // ログイン時は行ったかどうかを全カードに出す（未ログインは自分の訪問が無いので出さない）
                        visitStatus={isLoggedIn ? (isUnvisited(manhole) ? 'unvisited' : 'visited') : undefined}
                        cornerLabel={manhole.distance !== undefined ? formatDistance(manhole.distance) : undefined}
                      />
                    );
                  })}
                </div>
              );
            })()}
          </section>
        )}
      </main>

      </PCShell>

      <Link
        href={uploadHref}
        // 投稿は唯一の主要CTA なので、ヘッダーの「投稿する」やレールと同じ
        // --chrome-cta（#bf5640）に揃える。紫はナビ／サインアップ用のアクセント。
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] right-3 z-40 inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#bf5640] px-4 py-3 text-xs font-extrabold text-white shadow-[0_8px_18px_rgba(168,70,47,0.30)] transition hover:bg-[#a8462f] sm:bottom-6 sm:right-6 sm:gap-2 sm:px-5 sm:py-4 sm:text-sm"
      >
        <Camera className="h-4 w-4 sm:h-5 sm:w-5" />
        写真を投稿
      </Link>

    </div>
  );
}

/**
 * 現在地が取れなかったときの案内。理由ごとに直し方を出し、「もう一度試す」を置く。
 * 一度「許可しない」を選ぶと、ブラウザはページから許可を求め直せない（ボタンを押しても即座に失敗する）。
 * なので denied は「設定で許可してから押す」手順を、端末に合わせて具体的に書く。
 */
function LocationHelp({ failure, onRetry }: { failure: LocationFailure; onRetry: () => void }) {
  const [platform, setPlatform] = useState<Platform>('other');
  useEffect(() => setPlatform(detectPlatform()), []);

  const title = {
    denied: '位置情報の使用が許可されていません',
    unavailable: '現在地がわかりませんでした',
    timeout: '現在地の取得に時間がかかっています',
    unsupported: 'このブラウザでは現在地を使えません',
  }[failure];

  const steps: Array<{ label: string; text: string }> = [];
  // other は PC（UA で iPhone・iPad・Android と判定できなかったもの）。PC で拒否したままの人が一番多いので、PC の手順を出す
  if (failure === 'denied') {
    if (platform === 'ios-other') {
      steps.push({ label: 'iPhone', text: '設定アプリ →（アプリ →）お使いのブラウザ（Chrome など）→「位置情報」を「このAppの使用中」に' });
    } else if (platform === 'ios-safari') {
      steps.push({ label: 'iPhone（Safari）', text: 'アドレスバーの「ぁあ」→「Webサイトの設定」→「位置情報」を「許可」。出てこないときは 設定アプリ →（アプリ →）Safari →「位置情報」を「確認」か「許可」に' });
    } else if (platform === 'android') {
      steps.push({ label: 'Android', text: 'アドレスバー左のアイコン →「権限」→「位置情報」を許可' });
    } else {
      steps.push({ label: 'Chrome・Edge', text: 'アドレスバー左のアイコン →「位置情報」を「許可」' });
      steps.push({ label: 'Mac の Safari', text: 'メニューの Safari →「設定」→「Webサイト」→「位置情報」でこのサイトを「許可」' });
    }
  } else if (failure === 'unavailable') {
    if (platform === 'ios-safari' || platform === 'ios-other') {
      steps.push({ label: 'iPhone', text: '設定アプリ →「プライバシーとセキュリティ」→「位置情報サービス」をオン' });
    } else if (platform === 'android') {
      steps.push({ label: 'Android', text: '画面上から下にスワイプして「位置情報」をオン' });
    } else {
      steps.push({ label: 'Mac', text: 'システム設定 →「プライバシーとセキュリティ」→「位置情報サービス」でお使いのブラウザをオン' });
      steps.push({ label: 'Windows', text: '設定 →「プライバシーとセキュリティ」→「位置情報」をオン' });
    }
  }

  return (
    <div className="mt-4 rounded-[14px] border border-[#e2a015]/40 bg-[#fff8e6] px-4 py-3 shadow-sm">
      <p className="flex items-center gap-1.5 text-sm font-extrabold text-[#8a5a00]">
        <MapPin className="h-4 w-4 shrink-0" />
        {title}
      </p>
      {steps.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {steps.map((step) => (
            <li key={step.label} className="text-xs leading-relaxed text-[#5c4a2a]">
              <span className="mr-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-[#8a5a00]">{step.label}</span>
              {step.text}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        {failure !== 'unsupported' && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[#bf5640] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#a8462f]"
          >
            <RefreshCw className="h-4 w-4" />
            {failure === 'denied' ? '許可したら、もう一度試す' : 'もう一度試す'}
          </button>
        )}
        <p className="text-xs text-[#6f6657]">それまでは、最近写真が投稿されたポケふたを新しい順に出しています</p>
      </div>
    </div>
  );
}
