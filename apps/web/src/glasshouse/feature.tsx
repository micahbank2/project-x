import { HouseIcon, InfoIcon } from "lucide-react";
import { lazy, Suspense } from "react";

// The product entry imports this file while the connection runtime is still
// initializing, so the screens load on first render.
import { defineExperimentalWebFeature } from "../product/WebFeature";

// The app asks for a GitHub star for the original project. In this copy that would read as a star
// for Project X, so the question counts as already answered.
if (typeof window !== "undefined") {
  try {
    window.localStorage.setItem("t3code:github-star-prompt:dismissed", "true");
  } catch {
    // Without storage the question may show once.
  }
}

const LazyHomeCount = lazy(() =>
  import("./HomeCount").then((module) => ({ default: module.HomeCount })),
);

function HomeCountSlot() {
  return (
    <Suspense fallback={null}>
      <LazyHomeCount />
    </Suspense>
  );
}

/** Project X: Home, the one list of everything that waits on the person. */
export const GLASSHOUSE_WEB_FEATURE = defineExperimentalWebFeature({
  id: "glasshouse.web",
  version: 1,
  routes: [
    {
      id: "home",
      path: "/home",
      load: () => import("./HomePage").then((module) => ({ default: module.HomePage })),
    },
    {
      id: "project",
      path: "/project",
      load: () => import("./ProjectPage").then((module) => ({ default: module.ProjectPage })),
    },
    {
      id: "start",
      path: "/start",
      load: () => import("./StartPage").then((module) => ({ default: module.StartPage })),
    },
  ],
  navigation: [
    {
      id: "home",
      label: "Home",
      path: "/home",
      order: 1,
      icon: HouseIcon,
      accessory: HomeCountSlot,
    },
  ],
  settings: [
    {
      id: "about-this-copy",
      label: "About this copy",
      path: "/settings/about-this-copy",
      order: 90,
      icon: InfoIcon,
      load: () => import("./AboutSettings").then((module) => ({ default: module.AboutSettings })),
    },
  ],
});
