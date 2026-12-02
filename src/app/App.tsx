import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { lazyScreen } from "./lib/lazyScreen.js";
import { clearOpener, getOpener } from "./lib/overlay.js";
import { FLOOR_HASH, parseHash, recordHash, seanceHash } from "./lib/route.js";
import type { Route } from "./lib/route.js";
import { loadExport, loadSeance, loadSongPage, loadTurntable } from "./lib/routeChunks.js";
import { ShopFloor } from "./screens/ShopFloor/ShopFloor.js";
import { RouteBoundary, RouteWait } from "./components/ScreenFrame.js";
import { Announcer } from "./components/Announcer.js";
import { MiniPlayer, miniPlayerShowing, useNowPlaying } from "./components/MiniPlayer.js";

// Four places, chosen by the URL hash: the shop floor, a record's turntable, its séance table and its export sheet. The floor stays
// mounted (hidden) once visited, so Back returns to the same open crates and scroll position.
// first-load R1: only the shop floor is in the entry chunk. The other three screens load by dynamic import, through the
// same loaders the shop floor prefetches with; while one loads, its own frame shows with its loading sentence. A screen
// whose chunk is already loaded renders at once (lib/lazyScreen.ts).
const Turntable = lazyScreen(loadTurntable, (m) => m.Turntable);
const SeanceTable = lazyScreen(loadSeance, (m) => m.SeanceTable);
const ExportSheet = lazyScreen(loadExport, (m) => m.ExportSheet);
const SongPage = lazyScreen(loadSongPage, (m) => m.SongPage);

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
  const miniShowing = miniPlayerShowing(useNowPlaying());

  // The export sheet is an overlay: the screen it was opened from stays mounted underneath, with the same
  // key and position, so its session and playback are untouched. A cold open shows the Turntable.
  const base = useRef<Route | null>(null);
  if (route.screen !== "export") base.current = route;
  const last = base.current;
  const baseRoute: Route =
    route.screen !== "export"
      ? route
      : last !== null && (last.screen === "seance" || last.screen === "record") && last.id === route.id
        ? last
        : { screen: "record", id: route.id };
  const closeHash =
    baseRoute.screen === "seance" ? seanceHash(baseRoute.id) : baseRoute.screen === "record" ? recordHash(baseRoute.id) : FLOOR_HASH;
  const closeSheet = () => {
    window.location.hash = closeHash;
  };

  const onRecord = baseRoute.screen !== "floor";
  const where = baseRoute.screen === "floor" ? "" : `${baseRoute.screen}/${baseRoute.id}`;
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

  // When the sheet closes, return focus to the control that opened it, or to the screen's heading when it is gone.
  const wasExport = useRef(route.screen === "export");
  useEffect(() => {
    const was = wasExport.current;
    wasExport.current = route.screen === "export";
    if (!was || route.screen === "export") return;
    const opener = getOpener();
    clearOpener();
    if (route.screen === "floor") return;
    if (opener?.element?.isConnected) {
      opener.element.focus();
      return;
    }
    const heading = screen.current?.querySelector<HTMLElement>("h1");
    if (heading) {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    } else {
      screen.current?.focus({ preventScroll: true });
    }
  }, [route.screen]);

  return (
    <div ref={screen} tabIndex={-1} className={miniShowing ? "screen has-miniplayer" : "screen"}>
      {floorSeen ? (
        <div hidden={onRecord}>
          <ShopFloor />
        </div>
      ) : null}
      {baseRoute.screen === "record" ? (
        <RouteBoundary key={`record/${baseRoute.id}`} route="record" backTo={FLOOR_HASH}>
          <Suspense fallback={<RouteWait route="record" backTo={FLOOR_HASH} />}>
            <Turntable key={baseRoute.id} id={baseRoute.id} />
          </Suspense>
        </RouteBoundary>
      ) : null}
      {baseRoute.screen === "seance" ? (
        <RouteBoundary key={`seance/${baseRoute.id}`} route="seance" backTo={recordHash(baseRoute.id)}>
          <Suspense fallback={<RouteWait route="seance" backTo={recordHash(baseRoute.id)} />}>
            <SeanceTable key={baseRoute.id} id={baseRoute.id} />
          </Suspense>
        </RouteBoundary>
      ) : null}
      {baseRoute.screen === "song" ? (
        <RouteBoundary key={`song/${baseRoute.id}`} route="record" backTo={FLOOR_HASH}>
          <Suspense fallback={<RouteWait route="record" backTo={FLOOR_HASH} />}>
            <SongPage key={baseRoute.id} id={baseRoute.id} />
          </Suspense>
        </RouteBoundary>
      ) : null}
      {route.screen === "export" ? (
        <RouteBoundary key={`export/${route.id}`} route="export" backTo={closeHash}>
          <Suspense fallback={null}>
            <ExportSheet key={route.id} id={route.id} onClose={closeSheet} />
          </Suspense>
        </RouteBoundary>
      ) : null}
      <Announcer />
      <MiniPlayer />
    </div>
  );
}

