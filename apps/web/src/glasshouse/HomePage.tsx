import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftIcon, CheckIcon, Undo2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { cn } from "../lib/utils";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { DecisionDetail } from "./DecisionDetail";
import { decisionGroup, decisionsOf, whyHere, type Decision, type DecisionGroup } from "./inbox";
import { projectKey } from "./ProjectPicker";
import { PutOnline, useOnlineProjects } from "./PutOnline";
import { SetUpLead } from "./SetUpLead";
import { bringBack, isPutAside, putAside, tomorrowMorning, usePutAside } from "./putAside";
import { TitleEmoji } from "./TitleEmoji";
import { formatAgo } from "./time";
import { useWorkerTasks } from "./useWorkerTasks";

const MINUTE = 60_000;

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a clock for "3m" labels and rows due back
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), MINUTE);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const SETTLED_HOLD = 20_000;

/**
 * Rows answered a moment ago. The answer takes a moment to come back from the agent, so the row
 * leaves at once and stays away for a while. If it still waits after that, it was not settled.
 */
function useJustSettled(): [ReadonlySet<string>, (key: string) => void] {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const settle = (key: string) => {
    setKeys((before) => new Set(before).add(key));
    window.setTimeout(
      () => setKeys((before) => new Set([...before].filter((entry) => entry !== key))),
      SETTLED_HOLD,
    );
  };
  return [keys, settle];
}

/** Everything waiting on the person across chats and workers, most pressing first. */
export function useDecisions() {
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const tasks = useWorkerTasks();
  const aside = usePutAside();
  const now = useNow();
  const all = decisionsOf({ threads, projects, tasks: tasks.environments });
  return {
    decisions: all.filter((decision) => !isPutAside(aside, decision, now)),
    loading: tasks.loading,
    failed: tasks.failed,
  };
}

const GROUPS: ReadonlyArray<{ readonly id: DecisionGroup; readonly title: string }> = [
  { id: "first", title: "Answer first" },
  { id: "check", title: "Finished, take a look" },
  { id: "later", title: "Can wait" },
];

/** What the last answer did. `undo` is there only when it can be taken back. */
interface Notice {
  readonly message: string;
  readonly undoKey: string | null;
  /** The project that just gained finished work, by `projectKey`. */
  readonly online?: string | null;
}

export function HomePage() {
  const navigate = useNavigate();
  const { decisions, loading, failed } = useDecisions();
  const [selected, setSelected] = useState<string | null>(null);
  const [settled, settle] = useJustSettled();
  const [notice, setNotice] = useState<Notice | null>(null);
  // On a narrow window the question covers the list once a row is opened.
  const [opened, setOpened] = useState(false);

  const shown = decisions.filter((decision) => !settled.has(decision.key));
  const current = shown.find((decision) => decision.key === selected) ?? shown[0] ?? null;

  const onlineProjects = useOnlineProjects();
  // The project to put online, "" for whichever comes first. Null keeps the window closed.
  const [online, setOnline] = useState<string | null>(null);

  const leave = (
    decision: Decision,
    message: string,
    undoKey: string | null,
    gained: string | null = null,
  ) => {
    const index = shown.findIndex((entry) => entry.key === decision.key);
    setSelected((shown[index + 1] ?? shown[index - 1])?.key ?? null);
    setNotice({ message, undoKey, online: gained });
    setOpened(shown.length > 1 && opened);
  };

  const openChat = (environmentId: EnvironmentId, threadId: ThreadId) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });

  const count = shown.length;
  const title = count === 0 ? "Home" : count === 1 ? "1 decision" : `${count} decisions`;
  const top = shown[0];
  const line =
    top === undefined
      ? ""
      : top.jobsWaiting > 0
        ? `${count === 1 ? "Answering it" : "Start with the first one. It"} frees up ${top.jobsWaiting === 1 ? "1 job" : `${top.jobsWaiting} jobs`}.`
        : count === 1
          ? ""
          : "The most pressing one is on top.";

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <WorkspacePageHeader electron={isElectron} className="border-b border-border">
        <h1 className="shrink-0 text-sm font-medium">{title}</h1>
        <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{line}</p>
        {onlineProjects.length > 0 ? (
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => setOnline("")}>
            Put it online
          </Button>
        ) : null}
        <SetUpLead />
        {online === null ? null : (
          <PutOnline projects={onlineProjects} start={online} onClose={() => setOnline(null)} />
        )}
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Decisions"
          className={cn(
            "min-h-0 w-full overflow-y-auto border-border px-2 pb-6 md:w-2/5 md:max-w-lg md:min-w-80 md:border-e",
            opened && "hidden md:block",
          )}
        >
          {failed ? (
            <p role="alert" className="mx-3 mt-3 text-sm text-muted-foreground">
              Some worker jobs didn't load, so this list may be missing a few. Chats are up to date.
            </p>
          ) : null}
          {GROUPS.map(({ id, title: heading }) => {
            const rows = shown.filter((decision) => decisionGroup(decision) === id);
            if (rows.length === 0) return null;
            return (
              <section key={id} aria-label={heading} className="pt-2">
                <div className="flex h-8 items-center justify-between px-3 text-sm text-muted-foreground">
                  <h2>{heading}</h2>
                  <span className="tabular-nums">{rows.length}</span>
                </div>
                <ul>
                  {rows.map((decision) => (
                    <li key={decision.key}>
                      <DecisionRow
                        decision={decision}
                        selected={decision.key === current?.key}
                        onSelect={() => {
                          setSelected(decision.key);
                          setNotice(null);
                          setOpened(true);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {count === 0 ? (
            <p className="px-3 pt-6 text-sm text-muted-foreground md:hidden" role="status">
              {loading ? "Checking your workers…" : "Nothing needs you."}
            </p>
          ) : null}
        </nav>
        <section
          aria-live="polite"
          className={cn(
            "scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pt-5 pb-10",
            opened ? "block" : "hidden md:block",
          )}
        >
          <div className="mx-auto flex max-w-xl flex-col gap-5">
            <Button
              size="sm"
              variant="ghost-muted"
              className="-ms-2.5 self-start md:hidden"
              onClick={() => setOpened(false)}
            >
              <ArrowLeftIcon />
              All decisions
            </Button>
            {notice ? (
              <NoticeBar
                notice={notice}
                onOnline={setOnline}
                onUndo={(key) => {
                  bringBack(key);
                  setSelected(key);
                  setNotice(null);
                }}
              />
            ) : null}
            {current ? (
              <DecisionDetail
                key={`${current.key}@${current.marker}`}
                decision={current}
                onSettled={(message, added) => {
                  settle(current.key);
                  leave(
                    current,
                    message,
                    null,
                    added && current.source === "task" && current.task.projectId
                      ? projectKey({
                          environmentId: current.environmentId,
                          id: current.task.projectId,
                        })
                      : null,
                  );
                }}
                onTomorrow={() => {
                  putAside(current, { until: tomorrowMorning() });
                  leave(current, "I'll ask again tomorrow morning.", current.key);
                }}
                onRemove={(reason) => {
                  putAside(current, { reason });
                  leave(current, "Removed from Home.", current.key);
                }}
                openChat={(threadId) =>
                  openChat(
                    current.source === "chat"
                      ? current.thread.environmentId
                      : current.environmentId,
                    threadId,
                  )
                }
              />
            ) : (
              <div role="status" className="flex flex-col gap-1">
                <h2 className="text-xl font-semibold">
                  {loading ? "Checking your workers…" : "Nothing needs you."}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {loading
                    ? "Your chats are already checked."
                    : "Go do something else. A question shows up here when an agent gets stuck."}
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </SidebarInset>
  );
}

function NoticeBar(props: {
  readonly notice: Notice;
  readonly onUndo: (key: string) => void;
  readonly onOnline: (project: string) => void;
}) {
  const { undoKey, online } = props.notice;
  return (
    <div
      role="status"
      className="flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card py-1 ps-3 pe-1.5 text-sm"
    >
      <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
      <span className="min-w-0 flex-1 break-words">{props.notice.message}</span>
      {online ? (
        <Button size="sm" variant="ghost-muted" onClick={() => props.onOnline(online)}>
          Put it online
        </Button>
      ) : null}
      {undoKey ? (
        <Button size="sm" variant="ghost-muted" onClick={() => props.onUndo(undoKey)}>
          <Undo2Icon />
          Undo
        </Button>
      ) : null}
    </div>
  );
}

function DecisionRow(props: {
  readonly decision: Decision;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const { decision } = props;
  const pressing = decisionGroup(decision) === "first";
  return (
    <button
      type="button"
      aria-current={props.selected ? "true" : undefined}
      onClick={props.onSelect}
      className={cn(
        "flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.selected ? "bg-sidebar-row-selected" : "hover:bg-sidebar-row-hover",
      )}
    >
      <TitleEmoji title={decision.title} className="size-6" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{decision.title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span
            className={cn(
              "shrink-0 rounded-sm bg-foreground/6 px-1",
              pressing && "text-warning-foreground",
              decision.kind === "check" && "text-success-foreground",
            )}
          >
            {whyHere(decision).short}
          </span>
          {decision.projectTitle ? <span className="truncate">{decision.projectTitle}</span> : null}
        </span>
      </span>
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {decision.since > 0 ? formatAgo(new Date(decision.since).toISOString()) : null}
      </span>
    </button>
  );
}
