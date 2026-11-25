import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { FLOOR_HASH } from "../lib/route.js";
import { Dust } from "./Dust.js";
import { RecordMark } from "./RecordMark.js";
import "./frame.css";

// first-load R2: the frames of the Turntable and the Séance table. They live in the entry chunk with their
// styles, so the wait while a route chunk loads is drawn in the same frame as the screen's own loading
// state, and nothing moves when the screen arrives.

export const RECORD_WAIT = "Bringing the record out from the back…";
export const SEANCE_WAIT = "Lighting the lamp…";
export const ROUTE_FAILED = "The shop could not be reached.";

/** The Turntable's frame: the page ground, the header with the wordmark and the way back, main and footer. */
export function RecordFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={className === undefined ? "shop turntable" : `shop turntable ${className}`}>
      <Dust />
      <header className="floor-head">
        <div className="floor-head-in">
          <a className="brand" href={FLOOR_HASH}>
            <RecordMark />
            <span className="wordmark">Gramophantom</span>
          </a>
          <a className="back-link" href={FLOOR_HASH}>
            <span aria-hidden="true">&larr; </span>Back to the shop floor
          </a>
        </div>
      </header>
      <main className="tt-main">{children}</main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

/** The Séance table's frame: the page ground, the way back to the turntable, main and footer. */
export function SeanceShell({ backTo, children, className }: { backTo: string; children: ReactNode; className?: string }) {
  return (
    <div className={className === undefined ? "shop seance" : `shop seance ${className}`}>
      <Dust />
      <header className="st-top">
        <a className="back-link" href={backTo}>
          <span aria-hidden="true">&larr; </span>Back to the turntable
        </a>
      </header>
      <main className="tt-main">{children}</main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

export type FramedRoute = "record" | "seance";

/** What shows while a route's chunk loads: the screen's frame and its own loading sentence. */
export function RouteWait({ route, backTo }: { route: FramedRoute; backTo: string }) {
  const note = (
    <p className="shop-note" role="status">
      {route === "seance" ? SEANCE_WAIT : RECORD_WAIT}
    </p>
  );
  return route === "seance" ? (
    <SeanceShell backTo={backTo} className="route-wait">
      {note}
    </SeanceShell>
  ) : (
    <RecordFrame className="route-wait">{note}</RecordFrame>
  );
}

/** What shows when a route's chunk could not be loaded. "Try again" reloads the page. */
export function RouteFailed({ route, backTo, onRetry }: { route: FramedRoute; backTo: string; onRetry: () => void }) {
  const note = (
    <p className="shop-note" role="alert">
      {ROUTE_FAILED}{" "}
      <button type="button" className="link-button" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
  return route === "seance" ? <SeanceShell backTo={backTo}>{note}</SeanceShell> : <RecordFrame>{note}</RecordFrame>;
}

interface BoundaryProps {
  route: FramedRoute | "export";
  backTo: string;
  children: ReactNode;
  /** Defaults to a page reload. */
  onRetry?: () => void;
}

/** Catches a route chunk that failed to load. The export sheet fails quietly: the screen under it stays. */
export class RouteBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("A screen could not be loaded.", error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { route, backTo } = this.props;
    if (route === "export") return null;
    const retry = this.props.onRetry ?? (() => window.location.reload());
    return <RouteFailed route={route} backTo={backTo} onRetry={retry} />;
  }
}
