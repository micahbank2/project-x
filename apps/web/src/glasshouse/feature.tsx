import { useNavigate } from "@tanstack/react-router";
import { HouseIcon, LayoutGridIcon } from "lucide-react";
import { useEffect } from "react";

// The product entry imports this file while the connection runtime is still
// initializing, so the screens load on first render.
import { defineExperimentalWebFeature } from "../product/WebFeature";

/** A launch at the app's front door opens Home. A reload or a link to a chat keeps its place. */
function launchedAtFrontDoor(): boolean {
  const entry = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (entry?.type === "reload") return false;
  const path = window.location.hash.startsWith("#/")
    ? window.location.hash.slice(1)
    : window.location.pathname;
  return path === "/";
}

// Read before the first navigation, which may already have left "/" when the app shell mounts.
let openHomeOnLaunch = typeof window !== "undefined" && launchedAtFrontDoor();

// The app asks for a GitHub star for the original project. In this copy that would read as a star
// for Project X, so the question counts as already answered.
if (typeof window !== "undefined") {
  try {
    window.localStorage.setItem("t3code:github-star-prompt:dismissed", "true");
  } catch {
    // Without storage the question may show once.
  }
}

function OpenHomeOnLaunch() {
  const navigate = useNavigate();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time startup redirect to Home
  useEffect(() => {
    if (!openHomeOnLaunch) return;
    // The app may open its startup chat in this same pass; the later navigation wins.
    const timer = window.setTimeout(() => {
      openHomeOnLaunch = false;
      void navigate({ to: "/$", params: { _splat: "home" }, replace: true });
    });
    return () => window.clearTimeout(timer);
  }, [navigate]);
  return null;
}

/** Project X: the Home and Spaces screens. */
export const GLASSHOUSE_WEB_FEATURE = defineExperimentalWebFeature({
  id: "glasshouse.web",
  version: 1,
  routes: [
    {
      id: "home",
      path: "/home",
      load: () => import("./GlasshouseHome").then((m) => ({ default: m.GlasshouseHome })),
    },
    {
      id: "spaces",
      path: "/spaces",
      load: () => import("./GlasshouseSpaces").then((m) => ({ default: m.GlasshouseSpaces })),
    },
  ],
  navigation: [
    { id: "home", label: "Home", path: "/home", order: 1, icon: HouseIcon },
    { id: "spaces", label: "Spaces", path: "/spaces", order: 2, icon: LayoutGridIcon },
  ],
  settings: [
    {
      id: "home",
      label: "Home",
      path: "/settings/home",
      order: 1,
      icon: HouseIcon,
      load: () => import("./GlasshouseSettings").then((m) => ({ default: m.GlasshouseSettings })),
    },
  ],
  coordinator: OpenHomeOnLaunch,
});
