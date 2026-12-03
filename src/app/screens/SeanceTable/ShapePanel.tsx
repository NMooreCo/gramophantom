import { useId, type ReactNode } from "react";

// The "Shape it yourself" disclosure. Presentational: the open state is lifted to the Séance table so
// the guide can open it. While closed the contents stay mounted (their state survives) but `hidden`
// and `inert` take them out of the tab order and the accessibility tree. The header is a native
// button, so Enter and Space toggle it with no key handler of our own.
export interface ShapePanelProps {
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}

export function ShapePanel({ open, onToggle, children }: ShapePanelProps) {
  const regionId = useId();
  return (
    <section className="st-shape" data-open={open ? "true" : "false"}>
      <h3 className="st-shape-heading">
        <button
          type="button"
          className="st-shape-header"
          aria-expanded={open}
          aria-controls={regionId}
          onClick={() => onToggle(!open)}
        >
          <span className="st-shape-title">Shape it yourself</span>
          <span className="st-shape-mark" aria-hidden="true">
            {open ? "−" : "+"}
          </span>
        </button>
      </h3>
      <div id={regionId} className="st-shape-body" hidden={!open} inert={!open}>
        {children}
      </div>
    </section>
  );
}
