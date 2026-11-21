// Hand-drawn motifs for the five crates, in plain ink strokes. Each fits a box from -40 to 40
// on both axes. Drawn here as SVG paths; there are no image files.

const INK = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Blues() {
  // A crescent moon, one star and a stretch of road.
  return (
    <g {...INK}>
      <path d="M8,-32 A26,26 0 1,0 8,26 A20,20 0 1,1 8,-32 Z" />
      <path d="M24,-24 l2,6 6,2 -6,2 -2,6 -2,-6 -6,-2 6,-2 z" />
      <path d="M-38,34 Q0,26 38,34" />
      <path d="M-14,34 l-4,5 M6,31 l-1,6 M26,33 l3,5" />
    </g>
  );
}

function HotJazz() {
  // A trumpet: mouthpiece, tubing, three valves and a flared bell.
  return (
    <g {...INK}>
      <path d="M-38,6 L-24,6" />
      <path d="M-24,6 H4 M-24,14 H4 M-24,6 Q-30,10 -24,14" />
      <path d="M4,6 L36,-12 V32 L4,14" />
      <path d="M-14,6 V-8 M-6,6 V-12 M2,6 V-8" />
      <path d="M-16,-8 h4 M-8,-12 h4 M0,-8 h4" />
    </g>
  );
}

function DanceBand() {
  // A mirror ball hung from the ceiling, throwing light.
  return (
    <g {...INK}>
      <path d="M0,-38 V-16" />
      <circle cx="0" cy="2" r="18" />
      <path d="M-18,2 H18 M-13,-9 H13 M-13,13 H13 M0,-16 V20 M-8,-15 Q-12,2 -8,19 M8,-15 Q12,2 8,19" />
      <path d="M-34,-10 l7,4 M34,-10 l-7,4 M-34,16 l7,-4 M34,16 l-7,-4 M0,32 v6" />
    </g>
  );
}

function OldTime() {
  // A banjo: round pot, long neck, strings and tuning pegs.
  return (
    <g {...INK}>
      <circle cx="-10" cy="12" r="19" />
      <circle cx="-10" cy="12" r="12" />
      <path d="M3,-1 L30,-28 M7,3 L34,-24" />
      <path d="M30,-28 L36,-34 M34,-24 L40,-30 M26,-24 l5,5" />
      <path d="M-14,14 l8,-6" />
    </g>
  );
}

function StageAndParlor() {
  // Stage curtains drawn back over a single footlight.
  return (
    <g {...INK}>
      <path d="M-38,-34 H38" />
      <path d="M-38,-34 Q-8,-4 -36,34 H-38 Z" />
      <path d="M38,-34 Q8,-4 36,34 H38 Z" />
      <path d="M-26,-30 Q-18,0 -30,30 M26,-30 Q18,0 30,30" />
      <path d="M-8,34 H8 M0,34 V22" />
      <path d="M0,14 q-4,-5 0,-10 q4,5 0,10 z" />
    </g>
  );
}

function Record() {
  // The fallback: a bare disc.
  return (
    <g {...INK}>
      <circle cx="0" cy="0" r="32" />
      <circle cx="0" cy="0" r="22" />
      <circle cx="0" cy="0" r="8" />
    </g>
  );
}

export function Motif({ crate }: { crate: string }) {
  switch (crate) {
    case "blues":
      return <Blues />;
    case "hot-jazz":
      return <HotJazz />;
    case "dance-band":
      return <DanceBand />;
    case "old-time":
      return <OldTime />;
    case "stage-and-parlor":
      return <StageAndParlor />;
    default:
      return <Record />;
  }
}
