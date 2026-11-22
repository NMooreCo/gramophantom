// Below the table: the step grid, the pads, the tempo dial and the offering button. Visuals only
// for now. Nothing here plays, records or exports, so nothing here is a working control.

const DRUM_ROWS = ["Kick", "Snare", "Closed hat", "Open hat"] as const;
const STEPS = 16;
const PADS = 8;
const TEMPO = 90;

// The dial sweeps 270 degrees, from 40 to 200 beats a minute.
const MIN_BPM = 40;
const MAX_BPM = 200;

function dialAngle(bpm: number): number {
  return -135 + ((bpm - MIN_BPM) / (MAX_BPM - MIN_BPM)) * 270;
}

export function Desk() {
  return (
    <section className="st-desk" aria-label="Rhythm and chops">
      <div className="st-card st-grid-card">
        <h2 className="st-heading">Steps</h2>
        <div className="st-grid" role="group" aria-label="Sixteen-step grid, four drum rows. Not playable yet.">
          {DRUM_ROWS.map((name) => (
            <div className="st-grid-row" key={name}>
              <span className="st-grid-label">{name}</span>
              <span className="st-steps" aria-hidden="true">
                {Array.from({ length: STEPS }, (_, i) => (
                  <span key={i} className={`st-step${Math.floor(i / 4) % 2 === 0 ? " st-step-odd" : ""}`} />
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="st-card st-pads-card">
        <h2 className="st-heading">Pads</h2>
        <div className="st-pads">
          {Array.from({ length: PADS }, (_, i) => (
            <button key={i} type="button" className="st-pad" aria-disabled="true" aria-label={`Pad ${i + 1}, not playable yet`}>
              {i + 1}
            </button>
          ))}
        </div>
      </div>

      <div className="st-card st-dial-card">
        <h2 className="st-heading">Tempo</h2>
        <div className="st-dial" role="img" aria-label={`Tempo dial, ${TEMPO} beats a minute. Not adjustable yet.`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {Array.from({ length: 28 }, (_, i) => {
              const a = ((-135 + (i / 27) * 270) * Math.PI) / 180;
              const long = i % 9 === 0;
              const r1 = 52;
              const r2 = long ? 44 : 48;
              return (
                <line
                  key={i}
                  className="dial-tick"
                  x1={60 + Math.sin(a) * r1}
                  y1={60 - Math.cos(a) * r1}
                  x2={60 + Math.sin(a) * r2}
                  y2={60 - Math.cos(a) * r2}
                />
              );
            })}
            <circle className="dial-knob" cx="60" cy="60" r="34" />
            <circle className="dial-cap" cx="60" cy="60" r="26" />
            <g transform={`rotate(${dialAngle(TEMPO)} 60 60)`}>
              <line className="dial-pointer" x1="60" y1="60" x2="60" y2="32" />
            </g>
          </svg>
          <p className="st-bpm">
            <span className="st-bpm-number">{TEMPO}</span> BPM
          </p>
        </div>
      </div>

      <div className="st-offering">
        <button type="button" className="st-offer" aria-disabled="true" aria-describedby="st-offer-note">
          Leave an offering
        </button>
        <p className="st-offer-note" id="st-offer-note">
          The offering table is still being laid.
        </p>
      </div>
    </section>
  );
}
