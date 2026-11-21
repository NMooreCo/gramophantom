// A candle in a dish, drawn as SVG. The flame's flicker is CSS and stops under prefers-reduced-motion.
import type { CSSProperties } from "react";

export function Candle({ seed }: { seed: number }) {
  // A different delay per candle so they do not flicker in step.
  const delay = `-${((seed * 0.73) % 3).toFixed(2)}s`;
  const style = { "--flicker-delay": delay } as CSSProperties;
  return (
    <svg className="candle" viewBox="0 0 40 70" aria-hidden="true" focusable="false" style={style}>
      <ellipse cx="20" cy="64" rx="17" ry="5" className="dish" />
      <rect x="13" y="30" width="14" height="33" rx="2" className="wax-body" />
      <path d="M13,34 q2,6 4,0 q2,8 4,0 q2,5 6,0" className="drip" />
      <path d="M20,30 v-4" className="wick" />
      <g className="flame">
        <path d="M20,26 C14,19 16,12 20,4 C24,12 26,19 20,26 Z" className="flame-outer" />
        <path d="M20,25 C17,21 18,17 20,13 C22,17 23,21 20,25 Z" className="flame-inner" />
      </g>
    </svg>
  );
}
