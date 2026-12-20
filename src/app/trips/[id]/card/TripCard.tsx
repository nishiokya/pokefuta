type Props = { photos: string[]; title: string; stats: string; date: string; portrait: boolean };

export default function TripCard({ photos, title, stats, date, portrait }: Props) {
  const columns = photos.length < 2 ? 1 : photos.length <= 4 ? 2 : 3;
  const rows = Math.ceil(photos.length / columns);
  const side = Math.floor(((portrait ? 774 : 492) - 12 * (columns - 1)) / columns);
  const ink = '#183c39';
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', backgroundColor: '#fff6df', color: ink, padding: portrait ? 48 : 40, fontFamily: 'Noto', fontWeight: 700 }}>
      <div style={{ display: 'flex', flexDirection: portrait ? 'column' : 'row', width: '100%', borderRadius: 38, backgroundColor: ink, alignItems: 'center', justifyContent: 'space-around' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: portrait ? 'center' : 'flex-start', width: portrait ? 960 : 496, color: '#fff9ea' }}>
          <div style={{ display: 'flex', fontSize: 27, color: '#ffda71', letterSpacing: 5 }}>POKÉFUTA TRIP</div>
          <div style={{ display: 'flex', marginTop: 20, fontSize: portrait ? 76 : 47, letterSpacing: -1 }}>{title}</div>
          {date && <div style={{ display: 'flex', marginTop: 16, fontSize: 29 }}>{date}</div>}
          <div style={{ display: 'flex', marginTop: 26, padding: '12px 20px', borderRadius: 18, fontSize: portrait ? 35 : 25, backgroundColor: '#ffda71', color: ink }}>{stats}</div>
          {!portrait && <div style={{ display: 'flex', marginTop: 68, fontSize: 23 }}>ポケふた写真館   /   pokefuta.com</div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} style={{ display: 'flex', gap: 12 }}>
              {photos.slice(i * columns, (i + 1) * columns).map((src, j) => (
                <img key={j} alt="" src={src} width={side} height={side} style={{ borderRadius: 20, border: '4px solid #fff9ea' }} />
              ))}
            </div>
          ))}
        </div>
        {portrait && <div style={{ display: 'flex', color: '#fff9ea', fontSize: 28 }}>ポケふた写真館   /   pokefuta.com</div>}
      </div>
    </div>
  );
}
