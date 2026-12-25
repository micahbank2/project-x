import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { useNavigate } from "@tanstack/react-router";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { isElectron } from "../env";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  displayTitle,
  hideRequest,
  isHidden,
  isMoving,
  needsYou,
  projectKey,
  projectKeyOfThread,
  timeOf,
  unhideRequest,
  useGlasshouseNavigation,
  useHiddenRequests,
} from "./model";
import { cardDomId, NeedsYouCard, ProjectIcon } from "./NeedsYouCard";
import { useDisplayName } from "./profile";
import { countPhrase, formatAgo, greetingFor } from "./time";
import "./glasshouse.css";

/** How many rows the left list shows before "Show all". */
const LIST_LIMIT = 7;

/** Re-renders once a minute so "3m" labels stay honest. */
export function useMinuteTick() {
  const [, setTick] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a clock that refreshes relative time labels
  useEffect(() => {
    const id = window.setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
}

export function useOpenThread() {
  const navigate = useNavigate();
  return (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  };
}

function joinNames(names: ReadonlyArray<string>): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

interface MovingSpace {
  readonly project: EnvironmentProject | null;
  readonly key: string;
  readonly title: string;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly latest: number;
}

/** When the agent's current run started. */
function startedAt(thread: EnvironmentThreadShell): number {
  return timeOf(thread.runtime?.activityStartedAt ?? thread.updatedAt);
}

/** How long the agent has worked, such as "working for 12m". */
function workedFor(thread: EnvironmentThreadShell): string {
  const ago = formatAgo(new Date(startedAt(thread)).toISOString());
  return ago === "now" || ago === "" ? "just started" : `working for ${ago}`;
}

export function GlasshouseHome() {
  useMinuteTick();
  const displayName = useDisplayName();
  const openThread = useOpenThread();
  const { openSpaces } = useGlasshouseNavigation();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const hidden = useHiddenRequests();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const projectByKey = new Map(projects.map((project) => [projectKey(project), project]));
  const projectOf = (thread: EnvironmentThreadShell) =>
    projectByKey.get(projectKeyOfThread(thread)) ?? null;

  const waitingAll = threads
    .filter(needsYou)
    .toSorted(
      (a, b) =>
        timeOf(b.pendingUserInputAt ?? b.updatedAt) - timeOf(a.pendingUserInputAt ?? a.updatedAt),
    );
  const done = waitingAll.filter((thread) => isHidden(hidden, thread));
  const waiting = waitingAll.filter((thread) => !isHidden(hidden, thread));
  const listRows = [...done, ...waiting];
  const visibleRows = showAll ? listRows : listRows.slice(0, LIST_LIMIT);

  const movingBySpace = new Map<string, MovingSpace>();
  for (const thread of threads.filter(isMoving)) {
    const key = projectKeyOfThread(thread);
    const project = projectOf(thread);
    const started = startedAt(thread);
    const current = movingBySpace.get(key);
    movingBySpace.set(key, {
      project,
      key,
      title: project?.title ?? displayTitle(thread.title),
      threads: [...(current?.threads ?? []), thread],
      latest: Math.max(current?.latest ?? 0, started),
    });
  }
  const moving = [...movingBySpace.values()].toSorted((a, b) => b.latest - a.latest);
  const movingThreads = moving
    .flatMap((space) => space.threads.map((thread) => ({ space, thread })))
    .toSorted((a, b) => startedAt(b.thread) - startedAt(a.thread));

  const focusCard = (thread: EnvironmentThreadShell) => {
    const id = cardDomId(thread);
    setFocusedKey(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const readyLine =
    waiting.length === 0
      ? "No agents are waiting for your answer."
      : `${countPhrase(waiting.length).replace(/ things?$/, "")} ${waiting.length === 1 ? "agent is" : "agents are"} waiting for your answer.`;
  const noteParts: string[] = [];
  if (moving.length > 0)
    noteParts.push(`${joinNames(moving.slice(0, 2).map((m) => m.title))} live`);
  if (waiting.length > 0) {
    const named = waiting.slice(0, 2).map((thread) => displayTitle(thread.title));
    const more = waiting.length - named.length;
    noteParts.push(
      `${joinNames(more > 0 ? [...named, `${more} more`] : named)} ${waiting.length === 1 ? "needs" : "need"} you`,
    );
  }

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="gh-root gh-frame">
        <WorkspacePageHeader electron={isElectron} className="gh-topbar">
          <span className="gh-topbar-title">Home</span>
        </WorkspacePageHeader>
        <div className="gh-scroll">
          <div className="gh-page">
            <div>
              <h1 className="gh-greeting">
                {greetingFor()}
                {displayName ? <span className="gh-greeting-sub">{displayName}</span> : null}
              </h1>
              <p className="gh-lede">
                I checked your threads.
                <br />
                {readyLine}
              </p>
              {noteParts.length > 0 ? <p className="gh-note">{noteParts.join("; ")}</p> : null}

              <section aria-label="Needs you">
                <ul className="gh-index">
                  {visibleRows.map((thread) => {
                    const isDone = isHidden(hidden, thread);
                    return (
                      <li key={cardDomId(thread)}>
                        <button
                          type="button"
                          className="gh-index-row"
                          data-done={isDone ? "true" : "false"}
                          aria-label={
                            isDone ? `Show ${displayTitle(thread.title)} again` : undefined
                          }
                          onClick={() => (isDone ? unhideRequest(thread) : focusCard(thread))}
                        >
                          <span className="gh-index-tile">
                            {isDone ? (
                              <CheckIcon aria-hidden />
                            ) : (
                              <ProjectIcon
                                project={projectOf(thread)}
                                fallbackTitle={displayTitle(thread.title)}
                              />
                            )}
                          </span>
                          <span className="gh-index-title">{displayTitle(thread.title)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {listRows.length > LIST_LIMIT ? (
                  <button
                    type="button"
                    className="gh-pill"
                    onClick={() => setShowAll((value) => !value)}
                  >
                    {showAll ? <ChevronUpIcon aria-hidden /> : <ChevronDownIcon aria-hidden />}
                    {showAll ? "Show fewer" : `Show all ${listRows.length}`}
                  </button>
                ) : null}
              </section>

              <section className="gh-moving" aria-labelledby="gh-moving">
                <h2 id="gh-moving" className="gh-section-label">
                  <span>Moving</span>
                  <button type="button" className="gh-link" onClick={() => openSpaces()}>
                    All spaces
                  </button>
                </h2>
                {moving.length === 0 ? (
                  <p className="gh-empty">No agents are working right now.</p>
                ) : (
                  <ul className="gh-moving-list">
                    {movingThreads.map(({ space, thread }) => (
                      <li key={cardDomId(thread)}>
                        <button
                          type="button"
                          className="gh-moving-row"
                          onClick={() => openThread(thread)}
                        >
                          <ProjectIcon project={space.project} fallbackTitle={space.title} />
                          <span className="flex min-w-0 flex-col pr-7 text-left leading-tight">
                            <span className="gh-index-title">{displayTitle(thread.title)}</span>
                            <span className="text-xs text-(--gh-text-faint) tabular-nums">
                              {space.title} · {workedFor(thread)}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <section className="gh-cards" aria-label="Waiting cards">
              {waiting.length === 0 ? (
                <div className="gh-cards-empty">
                  You're all caught up. Cards appear here when an agent asks for approval or asks
                  you a question.
                </div>
              ) : (
                waiting.map((thread) => (
                  <NeedsYouCard
                    key={cardDomId(thread)}
                    thread={thread}
                    project={projectOf(thread)}
                    focused={focusedKey === cardDomId(thread)}
                    onOpenChat={() => openThread(thread)}
                    onHide={() => hideRequest(thread)}
                  />
                ))
              )}
            </section>
          </div>
          <p className="gh-credit">
            Project X is unofficial. It is based on Up.computer and T3 Code.
          </p>
        </div>
      </div>
    </SidebarInset>
  );
}
