import type { CSSProperties } from 'react';
import type { TripStyle } from '@/lib/trip-style';

type Props = {
  template: TripStyle; photos: string[]; labels: string[]; title: string; heading: string;
  count: number; location: string; date: string; portrait: boolean;
};

const box = (left: number, top: number, width: number, height: number): CSSProperties =>
  ({ display: 'flex', position: 'absolute', left, top, width, height });

function line(text: string, x: number, y: number, w: number, size: number, css: CSSProperties = {}) {
  const units = [...text].reduce((n, c) => n + (/^[a-z0-9 .,/:-]$/i.test(c) ? 0.68 : 1), 0);
  return <div style={{ ...box(x, y, w, size * 1.42), fontSize: Math.min(size, Math.floor(w / Math.max(units, 1))),
    alignItems: 'center', whiteSpace: 'nowrap', overflow: 'hidden', ...css }}>{text}</div>;
}

const serif = { fontFamily: 'Serif', fontWeight: 400 } as const;
const hand = { fontFamily: 'Hand', fontWeight: 400 } as const;
const end = { justifyContent: 'flex-end' } as const;
const center = { justifyContent: 'center' } as const;
const number = (n: number) => String(n).padStart(2, '0');

function Journal({ photos, title, location, heading, date, portrait: v }: Props) {
  const x = v ? 56 : 644;
  const w = v ? 968 : 516;
  const big = v ? (photos.length > 1 ? 680 : 634) : 576;
  return <>
    <img alt="" src={photos[0]} style={box(v ? (photos.length > 1 ? 56 : 223) : 27, v ? 320 : 27, big, big)} />
    {line('T R A V E L   J O U R N A L', x, v ? 44 : 26, w / 2, v ? 23 : 16)}
    {line('JAPAN', x + w / 2, v ? 44 : 26, w / 2, v ? 23 : 16, end)}
    <div style={{ ...box(x, v ? 98 : 65, w, 2), backgroundColor: '#483425' }} />
    {line(heading, x - 5, v ? 95 : 58, w, v ? 151 : 108, serif)}
    {line(title, x, v ? 1035 : photos.length > 1 ? 215 : 264, w, v ? 64 : 41)}
    {photos.slice(1).map((src, i) => {
      const side = v ? 270 : 250;
      return <img key={i} alt="" src={src}
        style={box(v ? 754 : x + i * 266, v ? 320 + i * 288 : 300, side, side)} />;
    })}
    {(v || photos.length < 3) && line('Travel notes', v ? 754 : 916, v ? 910 : 413, v ? 270 : 240, 37,
      { ...serif, color: '#a54b28' })}
    {line([location, date].filter(Boolean).join('   /   '), x, v ? 1240 : 571, v ? 726 : 360, v ? 28 : 18)}
    {line('pokefuta.com', x + w - 190, v ? 1240 : 567, 190, v ? 28 : 22, { ...serif, ...end })}
  </>;
}

function Diary({ photos, title, heading, date, labels, location, portrait: v }: Props) {
  const positions = v ? [[61, 200, 619, -6], [649, 339, 366, 8], [590, 796, 398, 4]]
    : [[50, 51, 469, -5], [533, 60, 253, 5], [713, 311, 243, -5]];
  const stamp = date ? date.slice(0, 10).replaceAll('-', '.') : 'JAPAN';
  const single = photos.length === 1;
  return <>
    {photos.map((src, i) => {
      const [x, y, width, rotate] = positions[i];
      const pad = v ? 16 : 11;
      const side = width - 2 * pad;
      return <div key={i} style={{ ...box(x, y, width, width + (v ? 43 : 31)), backgroundColor: '#fffdf9',
        transform: `rotate(${rotate}deg)`, boxShadow: '0px 6px 15px #64432c33' }}>
        <img alt="" src={src} style={box(pad, pad, side, side)} />
        {line(labels[i], pad, width - pad, side, v ? 29 : 21, { color: '#244674' })}
        {i !== 1 && <div style={{ ...box(width * .31, -14, width * .38, v ? 45 : 32),
          backgroundColor: i === 0 ? '#f08265aa' : '#6a9bbeaa', transform: 'rotate(4deg)' }} />}
      </div>;
    })}
    {line('Dear ' + heading + ',', v ? 58 : single ? 580 : 824, v ? 20 : 26, v ? 704 : single ? 560 : 338, v ? 105 : 65,
      { ...hand, transform: 'rotate(-4deg)' })}
    <div style={{ ...box(v ? 811 : 1020, v ? 56 : 351, v ? 200 : 141, v ? 200 : 141),
      border: '4px solid #b44732', color: '#b44732', borderRadius: '50%', transform: 'rotate(13deg)',
      flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontSize: v ? 25 : 18 }}>
      <span>TRIP</span>
      <span style={{ borderTop: '2px solid #b44732', borderBottom: '2px solid #b44732', margin: 6, padding: 4 }}>{stamp}</span>
      <span>POST</span>
    </div>
    <div style={{ ...box(v ? 60 : single ? 584 : 828, v ? 915 : 119, v ? 485 : single ? 538 : 344, v ? 230 : 137),
      transform: 'rotate(-3deg)', fontSize: [...title].length > 18 ? (v ? 39 : 25) : (v ? 49 : 31),
      alignItems: 'center', lineHeight: 1.35, wordBreak: 'break-all' }}>{title}</div>
    {line(location, v ? 68 : single ? 588 : 835, v ? 1150 : 250, v ? 470 : 325, v ? 28 : 20, { color: '#a74332' })}
    {line(date, v ? 68 : 50, v ? 1202 : 586, 445, v ? 27 : 19, hand)}
    {line('pokefuta.com', v ? 65 : 960, v ? 1266 : 575, 210, v ? 32 : 25, { ...hand, ...(v ? {} : end) })}
  </>;
}

function Archive({ photos, count, labels, title, location, date, portrait: v }: Props) {
  const columns = Math.ceil(Math.sqrt(photos.length));
  const rows = Math.ceil(photos.length / columns);
  const cell = (v ? 960 : 657) / columns;
  const height = Math.min((v ? 985 : 595) / rows, cell + 12);
  const side = Math.floor(Math.min(cell - 16, height - (v ? 55 : 37)));
  const left = v ? 59 : 44;
  return <>
    {line('POKÉFUTA   /   COLLECTION', left, v ? 40 : 66, 416, v ? 24 : 21)}
    {line(title, left, v ? 90 : 105, v ? 690 : 440, v ? 60 : 41)}
    {line(number(count), v ? 760 : 26, v ? 2 : 119, v ? 210 : 351, v ? 137 : 225, { color: '#df4c1a' })}
    {line('LIDS', v ? 951 : 349, v ? 124 : 339, 100, v ? 25 : 34)}
    {line(location, left, v ? 1247 : 452, v ? 404 : 434, v ? 26 : 24)}
    {line(date, v ? 477 : left, v ? 1248 : 497, 387, 22)}
    {line('pokefuta.com', v ? 852 : left, v ? 1245 : 558, 180, 25, serif)}
    <div style={{ ...box(left, v ? 211 : 50, v ? 962 : 431, 2), backgroundColor: '#18201e' }} />
    {photos.map((src, i) => {
      const row = Math.floor(i / columns);
      const rowCount = Math.min(columns, photos.length - row * columns);
      const x = (v ? 540 : 841) + (i % columns - rowCount / 2) * cell;
      const y = (v ? 728 : 315) + (row - rows / 2) * height;
      return <div key={i} style={box(x, y, cell, height)}>
        <img alt="" src={src} style={{ ...box((cell - side) / 2, 0, side, side), borderRadius: '50%' }} />
        {line(number(i + 1) + '   ' + labels[i], 6, side + 5, cell - 12, v ? 24 : 17, center)}
      </div>;
    })}
  </>;
}

export default function TripCard(props: Props) {
  const { template, portrait } = props;
  const [backgroundColor, color] = { journal: ['#f8f5ef','#432f22'], diary: ['#f5e9d6','#244674'], archive: ['#f2f2eb','#18201e'] }[template];
  return <div style={{ display: 'flex', position: 'relative', width: portrait ? 1080 : 1200, height: portrait ? 1350 : 630,
    backgroundColor, color, fontFamily: 'Noto', fontWeight: 700 }}>
    {template === 'journal' ? <Journal {...props} /> : template === 'diary' ? <Diary {...props} /> : <Archive {...props} />}
  </div>;
}
