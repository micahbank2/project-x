import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { isElectron } from "../env";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { cardDomId, NeedsYouCard, ProjectTile } from "./NeedsYouCard";
import { countPhrase, formatAgo, greetingFor } from "./time";
import "./glasshouse.css";

function needsYou(thread: EnvironmentThreadShell): boolean {
  return thread.archivedAt === null && (thread.hasPendingApprovals || thread.hasPendingUserInput);
}

function isRunning(thread: EnvironmentThreadShell): boolean {
  if (thread.archivedAt !== null || needsYou(thread)) return false;
  const status = resolveThreadListStatus(thread);
  return status === "working" || status === "preparing";
}

function requestTime(thread: EnvironmentThreadShell): number {
  return Date.parse(thread.pendingUserInputAt ?? thread.updatedAt) || 0;
}

/** Re-renders once a minute so "3m" labels stay honest. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a clock that refreshes relative time labels
  useEffect(() => {
    const id = window.setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
}

export function GlasshouseHome() {
  useMinuteTick();
  const navigate = useNavigate();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const projectTitle = (thread: EnvironmentThreadShell): string | null =>
    projects.find(
      (project) =>
        project.environmentId === thread.environmentId && project.id === thread.projectId,
    )?.title ?? null;

  const waiting = threads.filter(needsYou).toSorted((a, b) => requestTime(b) - requestTime(a));
  const running = threads
    .filter(isRunning)
    .toSorted(
      (a, b) =>
        (Date.parse(b.runtime?.activityStartedAt ?? b.updatedAt) || 0) -
        (Date.parse(a.runtime?.activityStartedAt ?? a.updatedAt) || 0),
    );

  const openChat = (thread: EnvironmentThreadShell) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  };

  const focusCard = (thread: EnvironmentThreadShell) => {
    const id = cardDomId(thread);
    setFocusedKey(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const ledeSecond =
    waiting.length === 0
      ? "Nothing needs you right now."
      : `${countPhrase(waiting.length)} ${waiting.length === 1 ? "is" : "are"} ready for you.`;

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <div className="gh-root gh-scroll">
        <div className="gh-page">
          <div>
            <h1 className="gh-greeting">
              {greetingFor()}
              <span className="gh-greeting-sub">here's your queue</span>
            </h1>
            <p className="gh-lede">
              Checked across your threads.
              <br />
              {ledeSecond}
            </p>

            <section aria-labelledby="gh-needs-you">
              <h2 id="gh-needs-you" className="gh-section-label gh-needs-label">
                <span>
                  Needs you
                  {waiting.length > 0 ? <span className="gh-count">{waiting.length}</span> : null}
                </span>
              </h2>
              <ul className="gh-index">
                {waiting.length === 0 ? (
                  <li className="gh-empty">No approvals or questions waiting.</li>
                ) : (
                  waiting.map((thread) => (
                    <li key={cardDomId(thread)}>
                      <button
                        type="button"
                        className="gh-index-row"
                        onClick={() => focusCard(thread)}
                      >
                        <ProjectTile title={projectTitle(thread) ?? thread.title} />
                        <span className="gh-index-title">{thread.title}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </section>

            <section className="gh-running" aria-labelledby="gh-running">
              <h2 id="gh-running" className="gh-section-label">
                <span>Running</span>
                {running.length > 0 ? <span>{running.length} running</span> : null}
              </h2>
              {running.length === 0 ? (
                <div className="gh-empty">No agents are running.</div>
              ) : (
                <ul className="gh-running-list">
                  {running.map((thread) => (
                    <li key={cardDomId(thread)}>
                      <button
                        type="button"
                        className="gh-running-row"
                        onClick={() => openChat(thread)}
                      >
                        <ProjectTile title={projectTitle(thread) ?? thread.title} />
                        <span className="gh-index-title">{thread.title}</span>
                        <span className="gh-running-meta">
                          {projectTitle(thread) ? <span>{projectTitle(thread)} ·</span> : null}
                          <span>
                            {formatAgo(thread.runtime?.activityStartedAt ?? thread.updatedAt)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="gh-cards" aria-label="Needs you">
            {waiting.length === 0 ? (
              <div className="gh-cards-empty">
                You're all caught up. Cards appear here when an agent asks for approval or asks you
                a question.
              </div>
            ) : (
              waiting.map((thread) => (
                <NeedsYouCard
                  key={cardDomId(thread)}
                  thread={thread}
                  projectTitle={projectTitle(thread)}
                  focused={focusedKey === cardDomId(thread)}
                  onOpenChat={() => openChat(thread)}
                />
              ))
            )}
          </section>
        </div>
      </div>
    </SidebarInset>
  );
}
