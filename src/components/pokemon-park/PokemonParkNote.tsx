import { ExternalLink } from 'lucide-react';
import type { PokemonPark } from '@/lib/pokemon-park';
import { pokemonParkLead } from '@/lib/pokemon-park';

interface Props {
  park: PokemonPark | null;
}

const linkClass =
  'inline-flex items-center gap-1 underline decoration-[#f0c9d3] underline-offset-2 hover:text-[#bf5640]';

/**
 * 「ポケモン公園の中にあるポケふた」: 遊具で遊べることと、公式のお知らせ・図鑑の特集へのリンク。
 * 見学時間に制限がある公園（サンド公園・ミジュマル公園など）は、時間外に行って撮れないことが
 * ないよう開園時間を目立たせる。公園の外の蓋では何も出さない。
 */
export default function PokemonParkNote({ park }: Props) {
  if (!park) return null;
  return (
    <section id="pokemon-park" className="scroll-mt-20 rounded-[14px] border border-[#f3c6d2] bg-[#fff5f8] px-4 py-3">
      <h3 className="font-pixelJp text-[13.5px] font-bold text-[#2c2a26]">🛝 ポケモン公園の中にあるポケふた</h3>
      <p className="mt-1.5 font-pixelJp text-[12.5px] leading-relaxed text-[#4a4339]">
        {pokemonParkLead(park)}ポケふたを見たあとに、子どもと遊具で遊べます。
      </p>
      {park.viewingHours && (
        <div id="viewing-hours" className="mt-2 rounded-[10px] border border-[#efd9a3] bg-[#fffaf0] px-3 py-2 font-pixelJp text-[12px] leading-relaxed text-[#4a4339]">
          <p className="font-bold text-[#7d4536]">⚠ 見学時間に制限あり — 公式の案内では、開園時間外は見学できません。</p>
          <p className="mt-1">
            <span className="font-bold">開園時間：</span>
            {park.viewingHours}
          </p>
          {park.viewingHoursNote && <p className="mt-1">{park.viewingHoursNote}</p>}
          <p className="mt-1 text-[11px] text-[#8a7c62]">
            {park.viewingHoursUrl && (
              <a href={park.viewingHoursUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                公式の利用時間
                <ExternalLink className="h-3 w-3" strokeWidth={2.2} />
              </a>
            )}
            {park.viewingHoursVerifiedAt && `（${park.viewingHoursVerifiedAt} 確認）`} 最新の利用時間をご確認ください。
          </p>
        </div>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-pixelJp text-[11.5px] font-bold text-[#7d4536]">
        {park.officialUrl && (
          <a href={park.officialUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
            開園のお知らせ
            <ExternalLink className="h-3 w-3" strokeWidth={2.2} />
          </a>
        )}
        <a href={park.featureUrl} className={linkClass}>
          全国のポケモン公園とポケふた（ポケふた図鑑）
        </a>
      </p>
    </section>
  );
}
