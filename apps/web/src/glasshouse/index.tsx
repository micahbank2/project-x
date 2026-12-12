import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { GlasshouseHome } from "./GlasshouseHome";
import { GlasshouseSpaces } from "./GlasshouseSpaces";
import { SPACES_PATH } from "./model";

export { GlasshouseSidebar } from "./GlasshouseSidebar";

/**
 * A fresh launch (or switching to this frontend) opens Home. A reload keeps the hash route,
 * so reloading a thread still returns to that thread.
 */
function isFreshLaunch(): boolean {
  const entry = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  return entry?.type !== "reload";
}

// On window, so hot reloads of this file do not count as a new launch.
const startupFlag = window as Window & { __glasshouseStartupHandled?: boolean };

/**
 * The one entry point the root layout mounts. Home ("#/") and Spaces ("#/spaces") show Glasshouse; every other route,
 * including the stock thread route, renders T3's own page unchanged.
 */
export function GlasshouseOutlet() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time startup redirect to Home
  useEffect(() => {
    if (startupFlag.__glasshouseStartupHandled) return;
    startupFlag.__glasshouseStartupHandled = true;
    if (pathname !== "/" && isFreshLaunch()) void navigate({ to: "/", replace: true });
  }, [navigate, pathname]);

  if (pathname === "/") return <GlasshouseHome />;
  // "#/spaces" is not in T3's route table, so it is drawn here before T3's not-found page.
  if (pathname === SPACES_PATH) return <GlasshouseSpaces />;
  return <Outlet />;
}

/** Home lives at "#/", so startup must not jump from it to the server's bootstrap thread. */
export const glasshouseOwnsHome: boolean = true;
