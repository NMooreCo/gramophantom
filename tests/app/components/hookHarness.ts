// A tiny harness for function components that use useState, useRef, useId and useEffect, in the
// node project (no DOM). It calls the real component with a real hook dispatcher, keeps state
// between renders, and returns the element tree so a test can find an element and call its
// handler, exactly as a click or key press would. Effects are not run. Only host elements may
// appear in the tree (the three synth components render nothing else).
import * as React from "react";
import type { ReactElement, ReactNode } from "react";

type Internals = { H: unknown };
const internals = (
  React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: Internals }
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

export interface Mounted {
  /** Render again with the current props and state; returns the tree. */
  tree(): ReactElement;
  /** Replace props, then render. */
  setProps(next: object): ReactElement;
}

export function mount<P extends object>(component: (props: P) => ReactNode, initial: P): Mounted {
  const slots: unknown[] = [];
  let props = initial;
  const render = (): ReactElement => {
    let cursor = 0;
    const dispatcher = {
      useState(init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
        const set = (v: unknown): void => {
          slots[i] = typeof v === "function" ? (v as (p: unknown) => unknown)(slots[i]) : v;
        };
        return [slots[i], set];
      },
      useRef(init: unknown) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = { current: init };
        return slots[i];
      },
      useId() {
        return `:h${cursor++}:`;
      },
      useEffect() {
        cursor++;
      },
    };
    const previous = internals.H;
    internals.H = dispatcher;
    try {
      return component(props) as ReactElement;
    } finally {
      internals.H = previous;
    }
  };
  return {
    tree: render,
    setProps(next) {
      props = next as P;
      return render();
    },
  };
}

export type Props = Record<string, unknown> & { children?: ReactNode };

/** Plain text of a node, skipping nothing. */
export function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf((node as ReactElement<Props>).props.children);
}

export function findAll(node: ReactNode, test: (tag: string, props: Props) => boolean): ReactElement<Props>[] {
  const out: ReactElement<Props>[] = [];
  const walk = (n: ReactNode): void => {
    if (n === null || n === undefined || typeof n !== "object") return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    const el = n as ReactElement<Props>;
    if (typeof el.type === "string" && test(el.type, el.props)) out.push(el);
    walk(el.props?.children);
  };
  walk(node);
  return out;
}

export function button(tree: ReactNode, name: string): ReactElement<Props> {
  const hit = findAll(tree, (t, p) => t === "button" && (p["aria-label"] === name || textOf(p.children) === name));
  if (hit.length !== 1) throw new Error(`expected one button "${name}", found ${hit.length}`);
  return hit[0] as ReactElement<Props>;
}

export function click(el: ReactElement<Props>): void {
  (el.props["onClick"] as () => void)();
}
