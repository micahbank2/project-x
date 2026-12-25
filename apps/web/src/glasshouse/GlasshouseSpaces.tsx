import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { SquarePenIcon } from "lucide-react";
import { useEffect } from "react";

import { isElectron } from "../env";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { useMinuteTick, useOpenThread } from "./GlasshouseHome";
import {
  displayTitle,
  needsYou,
  projectKey,
  projectKeyOfThread,
  takePendingSpaceFocus,
  threadKey,
  timeOf,
} from "./model";
import { ProjectIcon } from "./NeedsYouCard";
import { formatAgo } from "./time";
import "./glasshouse.css";

function spaceDomId(key: string) {
  return `gh-space-${key}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function scrollToPendingSpace() {
  const key = takePendingSpaceFocus();
  if (key) document.getElementById(spaceDomId(key))?.scrollIntoView({ block: "start" });
}

/** Spaces: every project with its threads, newest first. */
export function GlasshouseSpaces() {
  useMinuteTick();
  const openThread = useOpenThread();
  // T3's own new-thread action, the one its sidebar uses for a project.
  const { handleNewThread } = useHandleNewThread();
  const projects = useProjects();
  const threads = useVisibleThreadShells().filter((thread) => thread.archivedAt === null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls to the project picked in the sidebar
  useEffect(() => {
    scrollToPendingSpace();
    window.addEventListener("glasshouse:space-focus", scrollToPendingSpace);
    return () => window.removeEventListener("glasshouse:space-focus", scrollToPendingSpace);
  }, []);

  const spaces = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    threads,
    "updated_at",
  );
  const threadsBySpace = new Map<string, typeof threads>();
  for (const thread of threads) {
    const key = projectKeyOfThread(thread);
    threadsBySpace.set(key, [...(threadsBySpace.get(key) ?? []), thread]);
  }

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="gh-root gh-frame">
        <WorkspacePageHeader electron={isElectron} className="gh-topbar">
          <span className="gh-topbar-title">Spaces</span>
        </WorkspacePageHeader>
        <div className="gh-scroll">
          <div className="gh-spaces">
            {spaces.length === 0 ? (
              <p className="gh-empty">No projects yet. Add one from the command palette.</p>
            ) : null}
            {spaces.map((project) => {
              const key = projectKey(project);
              const spaceThreads = (threadsBySpace.get(key) ?? []).toSorted(
                (a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt),
              );
              const waiting = spaceThreads.filter(needsYou).length;
              return (
                <section key={key} id={spaceDomId(key)} className="gh-space">
                  <header className="gh-card-head">
                    <ProjectIcon project={project} fallbackTitle={project.title} />
                    <span className="gh-card-title">{project.title}</span>
                    <span className="gh-space-meta">
                      {spaceThreads.length} {spaceThreads.length === 1 ? "thread" : "threads"}
                      {waiting > 0 ? ` · ${waiting} waiting` : ""}
                    </span>
                    <button
                      type="button"
                      className="gh-space-new"
                      aria-label={`New thread in ${project.title}`}
                      onClick={() =>
                        void handleNewThread(scopeProjectRef(project.environmentId, project.id))
                      }
                    >
                      <SquarePenIcon aria-hidden />
                      <span>New thread</span>
                    </button>
                  </header>
                  {spaceThreads.length === 0 ? (
                    <p className="gh-space-empty">No threads yet.</p>
                  ) : (
                    <ul className="gh-space-list">
                      {spaceThreads.map((thread) => {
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
                              className="gh-space-row"
                              onClick={() => openThread(thread)}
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
                              <span className="gh-index-title">{displayTitle(thread.title)}</span>
                              <span className="gh-moving-meta">{formatAgo(thread.updatedAt)}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}
