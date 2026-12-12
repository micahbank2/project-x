import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { GlasshouseHome } from "./GlasshouseHome";

export { SidebarHomeLink } from "./SidebarHomeLink";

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
 * The one entry point the root layout mounts. Home ("#/") shows Glasshouse; every other route,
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

  return pathname === "/" ? <GlasshouseHome /> : <Outlet />;
}

/** Home lives at "#/", so startup must not jump from it to the server's bootstrap thread. */
export const glasshouseOwnsHome: boolean = true;
