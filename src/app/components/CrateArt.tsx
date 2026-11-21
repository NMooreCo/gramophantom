// The wooden crate seen from the front, with the tops of a few sleeves standing in it.
export function CrateArt() {
  const tops = [
    { x: 14, h: 34, r: -3 },
    { x: 44, h: 40, r: 1 },
    { x: 74, h: 32, r: -1 },
    { x: 104, h: 38, r: 3 },
    { x: 134, h: 35, r: -2 },
  ];
  return (
    <svg className="crate-art" viewBox="0 0 180 120" aria-hidden="true" focusable="false">
      {tops.map((t, i) => (
        <rect key={i} x={t.x} y={52 - t.h} width="34" height={t.h + 20} rx="2" className="sleeve-top" transform={`rotate(${t.r} ${t.x + 17} 70)`} />
      ))}
      <rect x="4" y="52" width="172" height="62" rx="3" className="crate-wood" />
      <path d="M4,72 H176 M4,92 H176" className="crate-slat" />
      <path d="M26,52 V114 M154,52 V114" className="crate-slat" />
      <rect x="4" y="52" width="172" height="7" rx="2" className="crate-rim" />
      <circle cx="90" cy="82" r="3" className="crate-nail" />
    </svg>
  );
}
