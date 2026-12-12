import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  HouseIcon,
  LayoutGridIcon,
  SearchIcon,
  SquarePenIcon,
} from "lucide-react";
import { useState } from "react";

import { openCommandPalette } from "../commandPaletteBus";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { SidebarChromeFooter } from "../components/sidebar/SidebarChrome";
import { T3Wordmark } from "../components/T3Wordmark";
import { useSidebarMobile } from "../components/ui/sidebar";
import { isElectron } from "../env";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useThreadRouteRef } from "../hooks/useThreadRouteTarget";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { useOpenThread } from "./GlasshouseHome";
import {
  displayTitle,
  isSettled,
  needsYou,
  projectKey,
  projectKeyOfThread,
  SPACES_PATH,
  threadKey,
  timeOf,
  useGlasshouseNavigation,
} from "./model";
import { ProjectIcon } from "./NeedsYouCard";
import { useThreadShortcuts } from "./shortcuts";
import "./glasshouse.css";

/** Recents shows the newest threads that are not settled. */
const RECENTS_LIMIT = 8;

/**
 * Glasshouse's sidebar: Home, Spaces, one row per project, then recent threads.
 * It keeps T3's search, new thread, settings and update controls.
 */
export function GlasshouseSidebar(_props: { readonly routeReveal?: unknown }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const openThread = useOpenThread();
  const { openSpaces } = useGlasshouseNavigation();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const newThreadContext = useHandleNewThread();
  const routeThreadRef = useThreadRouteRef();
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const [recentsOpen, setRecentsOpen] = useState(true);

  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };

  const liveThreads = threads.filter((thread) => thread.archivedAt === null);
  const waitingProjects = new Set(liveThreads.filter(needsYou).map(projectKeyOfThread));
  const spaces = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    liveThreads,
    "updated_at",
  );
  // The shortcuts walk this whole list; Recents shows its first rows.
  const unsettled = liveThreads
    .filter((thread) => !isSettled(thread))
    .toSorted((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt));
  const recents = unsettled.slice(0, RECENTS_LIMIT);
  useThreadShortcuts({
    orderedThreads: unsettled,
    routeThreadRef,
    openThread: (thread) => {
      closeMobile();
      openThread(thread);
    },
  });
  const activeThreadKey = routeThreadRef
    ? `${routeThreadRef.environmentId}:${routeThreadRef.threadId}`
    : null;

  const onNewThread = () => {
    closeMobile();
    void startNewThreadFromContext({
      activeDraftThread: newThreadContext.activeDraftThread,
      activeThread: newThreadContext.activeThread ?? undefined,
      defaultProjectRef: newThreadContext.defaultProjectRef,
      handleNewThread: newThreadContext.handleNewThread,
    }).then((started) => {
      if (!started) openCommandPalette({ open: "new-thread-in" });
    });
  };

  return (
    <div className="gh-sidebar">
      <div className={`gh-side-head${isElectron ? " drag-region" : ""}`}>
        <span className="gh-side-brand">
          <T3Wordmark aria-label="T3" />
        </span>
        <button
          type="button"
          className="gh-side-icon"
          aria-label="Search"
          onClick={() => openCommandPalette()}
        >
          <SearchIcon aria-hidden />
        </button>
      </div>

      <div className="gh-side-actions">
        <button
          type="button"
          className="gh-side-new"
          onClick={onNewThread}
          disabled={projects.length === 0}
        >
          <SquarePenIcon aria-hidden />
          <span>New thread</span>
        </button>
      </div>

      <div className="gh-side-scroll">
        <nav className="gh-side-nav" aria-label="Glasshouse">
          <button
            type="button"
            className="gh-side-row"
            data-active={pathname === "/" ? "true" : "false"}
            onClick={() => {
              closeMobile();
              void navigate({ to: "/" });
            }}
          >
            <HouseIcon aria-hidden className="gh-side-glyph" />
            <span className="gh-side-label">Home</span>
          </button>
          <button
            type="button"
            className="gh-side-row"
            data-active={pathname === SPACES_PATH ? "true" : "false"}
            onClick={() => {
              closeMobile();
              openSpaces();
            }}
          >
            <LayoutGridIcon aria-hidden className="gh-side-glyph" />
            <span className="gh-side-label">Spaces</span>
          </button>
        </nav>

        {spaces.length > 0 ? (
          <ul className="gh-side-list" aria-label="Projects">
            {spaces.map((project) => {
              const key = projectKey(project);
              const waits = waitingProjects.has(key);
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="gh-side-row"
                    onClick={() => {
                      closeMobile();
                      openSpaces(key);
                    }}
                  >
                    <ProjectIcon project={project} fallbackTitle={project.title} />
                    <span className="gh-side-label">{project.title}</span>
                    {waits ? (
                      <span className="gh-side-dot" data-tone="waiting" aria-label="Needs you" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {recents.length > 0 ? (
          <section className="gh-side-recents">
            <button
              type="button"
              className="gh-side-section"
              aria-expanded={recentsOpen}
              onClick={() => setRecentsOpen((open) => !open)}
            >
              {recentsOpen ? <ChevronDownIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}
              <span>Recents</span>
            </button>
            {recentsOpen ? (
              <ul className="gh-side-list">
                {recents.map((thread) => {
                  const status = resolveThreadListStatus(thread);
                  const tone = needsYou(thread)
                    ? "waiting"
                    : status === "working" || status === "preparing"
                      ? "running"
                      : null;
                  return (
                    <li key={threadKey(thread)}>
                      <button
                        type="button"
                        className="gh-side-row gh-side-recent"
                        data-active={activeThreadKey === threadKey(thread) ? "true" : "false"}
                        onClick={() => {
                          closeMobile();
                          openThread(thread);
                        }}
                      >
                        <span className="gh-side-lead">
                          {tone ? (
                            <span
                              className="gh-side-dot"
                              data-tone={tone}
                              aria-label={tone === "waiting" ? "Needs you" : "Working"}
                            />
                          ) : null}
                        </span>
                        <span className="gh-side-label">{displayTitle(thread.title)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        ) : null}
      </div>

      <SidebarChromeFooter />
    </div>
  );
}
