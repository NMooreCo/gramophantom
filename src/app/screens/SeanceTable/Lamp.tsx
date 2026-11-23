// The lamp: a fixed background layer behind the whole screen. Its light is drawn in seance.css from
// tokens. The glow carries the `flicker` class, which base.css stops under reduced motion.

export function Lamp() {
  return (
    <div className="st-lamp" aria-hidden="true">
      <div className="st-lamp-glow flicker" />
    </div>
  );
}
