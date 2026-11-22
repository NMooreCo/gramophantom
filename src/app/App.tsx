import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { parseHash } from "./lib/route.js";
import type { Route } from "./lib/route.js";
import { ShopFloor } from "./screens/ShopFloor/ShopFloor.js";
import { SeanceTable } from "./screens/SeanceTable/SeanceTable.js";
import { ExportSheet } from "./screens/ExportSheet/ExportSheet.js";
import { Turntable } from "./screens/Turntable/Turntable.js";

// Four places, chosen by the URL hash: the shop floor, a record's turntable, its séance table and its export sheet. The floor stays
// mounted (hidden) once visited, so Back returns to the same open crates and scroll position.

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function App() {
  const route = useRoute();
  const onRecord = route.screen !== "floor";
  const where = route.screen === "floor" ? "" : `${route.screen}/${route.id}`;
  const [floorSeen, setFloorSeen] = useState(!onRecord);
  const floorScroll = useRef(0);
  const first = useRef(true);
  const screen = useRef<HTMLDivElement | null>(null);

  if (!onRecord && !floorSeen) setFloorSeen(true);

  useLayoutEffect(() => {
    if (onRecord) {
      window.scrollTo(0, 0);
    } else {
      window.scrollTo(0, floorScroll.current);
    }
  }, [onRecord, where]);

  // Remember where the floor was scrolled to, at the moment the hash changes and before the floor is hidden.
  const onRecordNow = useRef(onRecord);
  onRecordNow.current = onRecord;
  useEffect(() => {
    const remember = () => {
      if (!onRecordNow.current) floorScroll.current = window.scrollY;
    };
    window.addEventListener("hashchange", remember);
    return () => window.removeEventListener("hashchange", remember);
  }, []);

  // After a change of screen, move keyboard focus to the new screen so it is read from the top.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    screen.current?.focus({ preventScroll: true });
  }, [onRecord, where]);

  return (
    <div ref={screen} tabIndex={-1} className="screen">
      {floorSeen ? (
        <div hidden={onRecord}>
          <ShopFloor />
        </div>
      ) : null}
      {route.screen === "record" ? <Turntable key={route.id} id={route.id} /> : null}
      {route.screen === "seance" ? <SeanceTable key={route.id} id={route.id} /> : null}
      {route.screen === "export" ? <ExportSheet key={route.id} id={route.id} /> : null}
    </div>
  );
}

