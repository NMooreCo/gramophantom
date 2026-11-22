// The one hanging lamp over the table. Its light is drawn in CSS behind it (seance.css).

export function Lamp() {
  return (
    <div className="st-lamp" aria-hidden="true">
      <svg viewBox="0 0 160 150" className="st-lamp-art">
        <line className="lamp-cord" x1="80" y1="0" x2="80" y2="58" />
        <rect className="lamp-socket" x="72" y="54" width="16" height="12" rx="2" />
        <path className="lamp-shade" d="M80 64 C52 66 34 92 24 124 L136 124 C126 92 108 66 80 64 Z" />
        <path className="lamp-shade-shine" d="M66 80 C58 92 52 106 48 118" />
        <ellipse className="lamp-mouth" cx="80" cy="124" rx="56" ry="8" />
        <ellipse className="lamp-bulb" cx="80" cy="126" rx="18" ry="5" />
      </svg>
    </div>
  );
}
