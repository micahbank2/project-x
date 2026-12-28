import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { cn } from "../lib/utils";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import type { AddedChange } from "./changes";
import { DecisionDetail } from "./DecisionDetail";
import { hardToUndo } from "./explainRequest";
import { decisionGroup, decisionsOf, whyHere, type Decision, type DecisionGroup } from "./inbox";
import { type Notice, NoticeBar } from "./NoticeBar";
import { PanelEdge, usePanelWidth } from "./PanelEdge";
import { projectKey } from "./ProjectPicker";
import { PutOnline, useOnlineProjects } from "./PutOnline";
import { SetUpLead } from "./SetUpLead";
import { bringBack, isPutAside, putAside, tomorrowMorning, usePutAside } from "./putAside";
import { TitleEmoji } from "./TitleEmoji";
import { formatAgo } from "./time";
import { useNow } from "./useNow";
import { useWorkerTasks } from "./useWorkerTasks";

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
  const all = decisionsOf({ threads, projects, tasks: tasks.environments, now });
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

export function HomePage() {
  const navigate = useNavigate();
  const { decisions, loading, failed } = useDecisions();
  // The Factory links to one decision.
  const linked = useLocation({
    select: (location) => (location.search as { readonly decision?: unknown }).decision,
  });
  const [selected, setSelected] = useState<string | null>(
    typeof linked === "string" ? linked : null,
  );
  const [settled, settle] = useJustSettled();
  const listWidth = usePanelWidth("home.list");
  const [notice, setNotice] = useState<Notice | null>(null);
  // On a narrow window the question covers the list once a row is opened.
  const [opened, setOpened] = useState(typeof linked === "string");

  const shown = decisions.filter((decision) => !settled.has(decision.key));
  const current = shown.find((decision) => decision.key === selected) ?? shown[0] ?? null;

  const onlineProjects = useOnlineProjects();
  // The project to put online, "" for whichever comes first. Null keeps the window closed.
  const [online, setOnline] = useState<string | null>(null);

  const leave = (
    decision: Decision,
    message: string,
    undoKey: string | null,
    change: AddedChange | null = null,
  ) => {
    const index = shown.findIndex((entry) => entry.key === decision.key);
    setSelected((shown[index + 1] ?? shown[index - 1])?.key ?? null);
    setNotice({
      message,
      undoKey,
      change,
      online: change
        ? projectKey({ environmentId: change.environmentId, id: change.projectId })
        : null,
    });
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
        <Button
          size="sm"
          className="shrink-0"
          onClick={() => void navigate({ to: "/start" } as never)}
        >
          New idea
        </Button>
        {online === null ? null : (
          <PutOnline projects={onlineProjects} start={online} onClose={() => setOnline(null)} />
        )}
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Decisions"
          style={listWidth.style}
          className={cn(
            "min-h-0 w-full overflow-y-auto border-border px-2 pb-6 md:w-[var(--panel-width,clamp(20rem,40%,32rem))] md:min-w-60 md:border-e",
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
        <PanelEdge
          panel={listWidth}
          of="previous"
          min={240}
          rest={360}
          className="hidden md:block"
        />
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
                key={notice.message + (notice.change?.id ?? "")}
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
                  leave(current, message, null, added);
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
          {decision.source === "chat" && decision.kind === "ok" ? (
            <OkLabel thread={decision.thread} />
          ) : (
            <span
              className={cn(
                "shrink-0 rounded-sm bg-foreground/6 px-1",
                pressing && "text-warning-foreground",
                decision.kind === "check" && "text-success-foreground",
              )}
            >
              {whyHere(decision).short}
            </span>
          )}
          {decision.projectTitle ? <span className="truncate">{decision.projectTitle}</span> : null}
        </span>
      </span>
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {decision.since > 0 ? formatAgo(new Date(decision.since).toISOString()) : null}
      </span>
    </button>
  );
}

/** The list's label for a request, red when the step is hard to undo. */
function OkLabel(props: { readonly thread: EnvironmentThreadShell }) {
  const { thread } = props;
  const pending = useAtomValue(
    environmentThreadDetails.pendingRequestsAtom(scopeThreadRef(thread.environmentId, thread.id)),
  );
  const approval = pending?.approvals[0];
  const red = approval !== undefined && hardToUndo(approval) !== null;
  return (
    <span
      className={cn(
        "shrink-0 rounded-sm px-1",
        red
          ? "bg-error-surface font-medium text-destructive-foreground"
          : "bg-foreground/6 text-warning-foreground",
      )}
    >
      {red ? "Hard to undo" : "Needs your OK"}
    </span>
  );
}
