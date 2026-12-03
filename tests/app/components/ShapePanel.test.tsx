import { createElement, useState } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ShapePanel } from "../../../src/app/screens/SeanceTable/ShapePanel.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll, mount, textOf } from "./hookHarness.js";

const child = createElement("input", { type: "text", "aria-label": "Inner", defaultValue: "kept" });
const html = (open: boolean): string =>
  renderToStaticMarkup(createElement(ShapePanel, { open, onToggle: () => {}, children: child }));
const header = (tree: ReactElement) => findAll(tree, (t, p) => t === "button" && p["className"] === "st-shape-header")[0]!;
const body = (tree: ReactElement) => findAll(tree, (t, p) => t === "div" && p["className"] === "st-shape-body")[0]!;

describe("ShapePanel", () => {
  it("has a native button header labelled 'Shape it yourself' with aria-expanded and aria-controls", () => {
    for (const open of [false, true]) {
      const tree = mount(ShapePanel, { open, onToggle: () => {}, children: child }).tree();
      const h = header(tree);
      expect(h.props["type"]).toBe("button");
      expect(textOf(findAll(h, (_t, p) => p["className"] === "st-shape-title")[0]!)).toBe("Shape it yourself");
      expect(h.props["aria-expanded"]).toBe(open);
      expect(h.props["aria-controls"]).toBe(body(tree).props["id"]);
      expect(h.props["aria-controls"]).toBeTruthy();
    }
  });

  it("calls onToggle with the negated value on click", () => {
    for (const open of [false, true]) {
      const onToggle = vi.fn();
      const tree = mount(ShapePanel, { open, onToggle, children: child }).tree();
      (header(tree).props["onClick"] as () => void)();
      expect(onToggle).toHaveBeenCalledExactlyOnceWith(!open);
    }
  });

  it("relies on native button behaviour for Enter and Space: no key handlers of its own", () => {
    const tree = mount(ShapePanel, { open: false, onToggle: () => {}, children: child }).tree();
    const all = findAll(tree, () => true);
    for (const el of all) {
      for (const k of ["onKeyDown", "onKeyUp", "onKeyPress"]) expect(el.props[k]).toBeUndefined();
    }
    expect(html(false)).toMatch(/<button type="button"/);
    expect(readFileSync("src/app/screens/SeanceTable/ShapePanel.tsx", "utf8")).not.toMatch(/onKey(Down|Up|Press)/);
  });

  it("closed body is hidden and inert; open body is neither", () => {
    const closed = body(mount(ShapePanel, { open: false, onToggle: () => {}, children: child }).tree());
    expect(closed.props["hidden"]).toBe(true);
    expect(closed.props["inert"]).toBe(true);
    const open = body(mount(ShapePanel, { open: true, onToggle: () => {}, children: child }).tree());
    expect(open.props["hidden"]).toBe(false);
    expect(open.props["inert"]).toBe(false);

    expect(html(false)).toMatch(/<div[^>]*class="st-shape-body"[^>]*hidden=""|<div[^>]*hidden=""[^>]*class="st-shape-body"/);
    expect(html(false)).toMatch(/<div[^>]*\binert=""/);
    expect(html(true)).not.toMatch(/\bhidden=""/);
    expect(html(true)).not.toMatch(/\binert=/);
  });

  it("keeps children mounted while closed, so an inner input keeps its state across close and open", () => {
    // A host that owns the open flag and the input's value, as the Séance table does.
    const Host = (): ReactElement => {
      const [open, setOpen] = useState(true);
      const [value, setValue] = useState("");
      const input = createElement("input", {
        type: "text",
        "aria-label": "Inner",
        value,
        onChange: (e: { target: { value: string } }) => setValue(e.target.value),
      });
      return ShapePanel({ open, onToggle: setOpen, children: input }) as ReactElement;
    };
    const m = mount(Host, {});
    const input = () => findAll(m.tree(), (t) => t === "input")[0]!;
    (input().props["onChange"] as (e: unknown) => void)({ target: { value: "swing" } });
    (header(m.tree()).props["onClick"] as () => void)();
    expect(header(m.tree()).props["aria-expanded"]).toBe(false);
    expect(body(m.tree()).props["hidden"]).toBe(true);
    expect(input().props["value"]).toBe("swing");
    expect(renderToStaticMarkup(m.tree())).toContain('value="swing"');
    (header(m.tree()).props["onClick"] as () => void)();
    expect(header(m.tree()).props["aria-expanded"]).toBe(true);
    expect(input().props["value"]).toBe("swing");
  });

  it("passes the accessibility scan, open and closed", () => {
    expect(scanMarkup(html(true))).toEqual([]);
    expect(scanMarkup(html(false))).toEqual([]);
  });
});

describe("ShapePanel styles", () => {
  const css = readFileSync("src/app/screens/SeanceTable/seance.css", "utf8");
  const start = css.indexOf(".st-shape {");
  const end = css.indexOf("/* end better-songs shape panel */");
  const block = css.slice(start, end);

  it("finds the block", () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
  });

  it("uses tokens only: no colour literals", () => {
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(block).not.toMatch(/\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color-mix)\(/i);
    expect(block).not.toMatch(/:\s*(white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown)\b/i);
  });

  it("gives the header a min-height of at least 44px", () => {
    const rule = /\.st-shape-header\s*\{([^}]*)\}/.exec(block)![1]!;
    const m = /min-height:\s*(\d+)px/.exec(rule);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(44);
  });

  it("uses no motion beyond a fade of at most 300ms, also under reduced motion", () => {
    const tokens = readFileSync("src/app/styles/tokens.css", "utf8");
    const fade = Number(/--dur-fade:\s*(\d+)ms/.exec(tokens)![1]);
    expect(fade).toBeLessThanOrEqual(300);
    const keyframes = /@keyframes\s+st-shape-fade\s*\{([\s\S]*?)\n\}/.exec(block)![1]!;
    expect(keyframes.replace(/opacity:\s*[\d.]+;/g, "")).not.toMatch(/[a-z-]+\s*:/);
    // Every duration in the block is --dur-fade or at most 300ms; no transform or translate anywhere.
    for (const m of block.matchAll(/(?:animation|transition)(?:-duration)?:[^;]*;/g)) {
      expect(m[0]).toMatch(/var\(--dur-fade\)|\b([0-9]|[1-9][0-9]|[12][0-9]{2}|300)ms\b/);
      expect(m[0]).not.toMatch(/var\(--dur-(?!fade)/);
    }
    expect(block).not.toMatch(/transform|translate|scale|rotate/);
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(block)![1]!;
    expect(reduced).toMatch(/animation-duration:\s*var\(--dur-fade\)/);
    expect(reduced).not.toMatch(/transform|translate|scale|rotate/);
  });
});
