// The Seance_Guide (first-visit R3): a small labelled region with four numbered steps that each point at a real control.
// Not a modal: it takes no focus on appear, traps nothing and covers nothing.
import { forwardRef } from "react";
import type { KeyboardEvent } from "react";
import "./guide.css";

export type GuideStepId = "summon" | "play" | "light" | "bounce";

export interface GuideStep {
  id: GuideStepId;
  label: string;
  note: string;
  /** Why the step cannot be used right now, or null when it can. */
  why: string | null;
}

export const GUIDE_STEP_LABELS: Record<GuideStepId, string> = {
  summon: "Summon a starter",
  play: "Play song",
  light: "Light a cell in the Program",
  bounce: "Bounce song",
};

export const GUIDE_STEP_NOTES: Record<GuideStepId, string> = {
  summon: "Builds a song from this record.",
  play: "Hear the song from the top.",
  light: "Turn a spirit on or off in a section.",
  bounce: "Save the song as a WAV.",
};

export interface SeanceGuideProps {
  steps: readonly GuideStep[];
  onStep(id: GuideStepId): void;
  onGotIt(): void;
}

export const SeanceGuide = forwardRef<HTMLHeadingElement, SeanceGuideProps>(function SeanceGuide({ steps, onStep, onGotIt }, headingRef) {
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      onGotIt();
    }
  };
  return (
    <section className="sg" role="region" aria-labelledby="sg-title" onKeyDown={onKeyDown}>
      <h2 className="sg-title" id="sg-title" tabIndex={-1} ref={headingRef}>
        Séance guide
      </h2>
      <ol className="sg-steps">
        {steps.map((s) => (
          <li key={s.id} className="sg-step">
            <button
              type="button"
              className="sg-step-btn"
              // The step moves focus to the real control, which has the same name: say so, so the two differ.
              aria-label={`Go to: ${s.label}`}
              aria-disabled={s.why !== null ? "true" : undefined}
              aria-describedby={s.why !== null ? `sg-why-${s.id}` : `sg-note-${s.id}`}
              onClick={() => onStep(s.id)}
            >
              {s.label}
            </button>
            <span className="sg-note" id={`sg-note-${s.id}`}>
              {s.note}
            </span>
            {s.why !== null ? (
              <span className="sg-why" id={`sg-why-${s.id}`}>
                {s.why}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      <button type="button" className="sg-got-it" onClick={onGotIt}>
        Got it
      </button>
    </section>
  );
});