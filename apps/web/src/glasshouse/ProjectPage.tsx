import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { isListedThreadLineage, type ScheduledTask, type ThreadId } from "@t3tools/contracts";
import type { SiteState, TaskAutomationListItem } from "@t3tools/tasks-contracts/v1";
import { useBotSectionLists, useBotStatus } from "@t3tools/tasks-web/botData";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { useLocation, useRouter } from "@tanstack/react-router";
import { FactoryIcon, SquarePenIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Switch } from "../components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import {
  isSidebarThreadClaimed,
  useClaimedSidebarThreadKeys,
} from "../product/sidebarThreadClaims";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { Busy } from "./Busy";
import { LiveLine } from "./LiveCard";
import { ChangeList } from "./ChangesView";
import { DecisionDetail } from "./DecisionDetail";
import { boardOf, doneToday } from "./factory";
import { FactoryFrame } from "./FactoryFrame";
import { IDEAS_KEY, NO_IDEAS, SavedIdeas } from "./idea";
import { type Decision, decisionsOf, type EnvironmentTasks } from "./inbox";
import { displayTitle, needsYou, timeOf } from "./model";
import { type Notice, NoticeBar } from "./NoticeBar";
import { openFactory, openIdea, openTasksSection, projectKey } from "./openProject";
import {
  clock,
  fromAutomation,
  fromMessage,
  type Scheduled,
  saysNext,
  saysWhen,
  weekOf,
} from "./projectSchedule";
import { bringBack, isPutAside, putAside, tomorrowMorning, usePutAside } from "./putAside";
import { PlanFirst } from "./PlanFirst";
import { PutOnline } from "./PutOnline";
import { RunIt } from "./RunIt";
import { SeeIt } from "./SeeIt";
import { isLead } from "./SetUpLead";
import { TitleEmoji } from "./TitleEmoji";
import { formatAgo } from "./time";
import { useFactoryFacts } from "./useFactoryFacts";
import { useNow } from "./useNow";
import { useProjectSchedule } from "./useProjectSchedule";
import { useWorkerTasks } from "./useWorkerTasks";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "chats", label: "Chats" },
  { id: "changes", label: "Changes" },
  { id: "schedule", label: "On a schedule" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** One project in one place: what needs you, its chats, what went into it, and what runs by itself. */
export function ProjectPage() {
  const search = useLocation({
    select: (location) => location.search as { readonly project?: unknown; readonly tab?: unknown },
  });
  const project = useProjects().find((entry) => projectKey(entry) === search.project);
  if (project === undefined)
    return (
      <FactoryFrame header={<h1 className="text-sm font-medium">Project</h1>}>
        <p role="status" className="p-6 text-sm text-muted-foreground">
          This project isn't available right now. Pick one in the sidebar.
        </p>
      </FactoryFrame>
    );
  return (
    <OneProject
      key={projectKey(project)}
      project={project}
      tab={TABS.find(({ id }) => id === search.tab)?.id ?? "overview"}
    />
  );
}

function OneProject({ project, tab }: { readonly project: EnvironmentProject; readonly tab: Tab }) {
  const router = useRouter();
  const startChat = useNewThreadHandler();
  const openChat = useOpenChat();
  const [ideas] = useLocalStorage(IDEAS_KEY, NO_IDEAS, SavedIdeas);
  const idea = ideas[projectKey(project)];
  const now = useNow();
  const chats = useProjectChats(project);
  const show = (next: Tab) =>
    void router.navigate({
      to: "/project",
      search: { project: projectKey(project), ...(next === "overview" ? {} : { tab: next }) },
      replace: true,
    } as never);
  const active = chats[0] ? formatAgo(chats[0].updatedAt, now) : null;

  return (
    <FactoryFrame
      header={
        <>
          <TitleEmoji title={project.title} className="size-6" />
          <h1 className="min-w-0 truncate text-sm font-medium">{project.title}</h1>
          <p className="hidden min-w-0 flex-1 truncate text-sm text-muted-foreground lg:block">
            {active === null ? "" : active === "now" ? "Active now" : `Active ${active} ago`}
          </p>
          <div className="min-w-0 flex-1 lg:hidden" />
          {idea ? (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => openIdea(router, project)}
            >
              {idea.started === 0
                ? "Finish your idea"
                : `Stage ${idea.started} of ${idea.plan?.length ?? idea.started}`}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => openFactory(router, project)}
          >
            <FactoryIcon />
            Factory
          </Button>
          <PlanFirst
            project={project}
            openChat={(threadId) => openChat(project.environmentId, threadId)}
          />
          <Button
            size="sm"
            className="shrink-0"
            onClick={() => void startChat(scopeProjectRef(project.environmentId, project.id))}
          >
            <SquarePenIcon />
            New chat
          </Button>
        </>
      }
    >
      <div className="scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-auto px-5 pt-4 pb-10 text-sm">
        <div className="mx-auto flex max-w-5xl flex-col gap-5">
          <ToggleGroup
            aria-label="Parts of this project"
            variant="segmented-outline"
            className="max-w-full self-start overflow-x-auto"
            value={[tab]}
            onValueChange={([next]) => {
              const picked = TABS.find(({ id }) => id === next);
              if (picked) show(picked.id);
            }}
          >
            {TABS.map(({ id, label }) => (
              <ToggleGroupItem key={id} value={id}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {tab === "overview" ? (
            <Overview project={project} chats={chats} now={now} show={show} />
          ) : tab === "chats" ? (
            <Chats chats={chats} now={now} />
          ) : tab === "changes" ? (
            <div className="max-w-3xl">
              <ChangeList project={project} />
            </div>
          ) : (
            <Schedule project={project} now={now} />
          )}
        </div>
      </div>
    </FactoryFrame>
  );
}

/** The chats the sidebar lists for this project, newest first. Bots and workers have their own places. */
function useProjectChats(project: EnvironmentProject): ReadonlyArray<EnvironmentThreadShell> {
  const claimed = useClaimedSidebarThreadKeys();
  return useVisibleThreadShells()
    .filter(
      (thread) =>
        thread.environmentId === project.environmentId &&
        thread.projectId === project.id &&
        thread.archivedAt === null &&
        isListedThreadLineage(thread.lineage) &&
        !isSidebarThreadClaimed(
          claimed,
          thread.environmentId,
          scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
        ),
    )
    .toSorted((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt));
}

function useOpenChat() {
  const router = useRouter();
  return (environmentId: EnvironmentProject["environmentId"], threadId: ThreadId) =>
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    } as never);
}

const count = (amount: number, one: string, many: string) =>
  amount === 1 ? `1 ${one}` : `${amount} ${many}`;

function Overview(props: {
  readonly project: EnvironmentProject;
  readonly chats: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: number;
  readonly show: (tab: Tab) => void;
}) {
  const { project, chats, now } = props;
  const { environmentId } = project;
  const router = useRouter();
  const openChat = useOpenChat();
  const threads = useVisibleThreadShells();
  const jobs = useWorkerTasks();
  const here = jobs.environments.find((entry) => entry.environmentId === environmentId);
  const { facts, failed } = useFactoryFacts(environmentId, project.id, here);
  const lead = useBotSectionLists([environmentId])[0]?.bots.find(
    (bot) => bot.projectId === project.id && isLead(bot),
  );
  const leadBusy = useBotStatus(environmentId, lead).state === "working";
  const aside = usePutAside();
  const made = useMadeSoFar(project, here);
  const { automations, messages } = useProjectSchedule(project);
  const board = boardOf({
    environmentId,
    projectId: project.id,
    tasks: here?.tasks ?? [],
    decisions: decisionsOf({ threads, projects: [project], tasks: here ? [here] : [], now }),
    workers: facts.workers,
    runs: facts.runs,
  });
  const decisions = board.needsYou.filter((decision) => !isPutAside(aside, decision, now));
  const jobsOn = [...board.building, ...board.checking].filter((card) => card.startedAt !== null);
  // A worker's own chat stands for its job, which is listed already.
  const working = chats.filter(
    (thread) => isThreadWorking(thread) && !jobsOn.some((card) => card.threadId === thread.id),
  );
  const finished = doneToday(facts.done, here?.unadded ?? new Set(), now);
  const next = [
    ...(automations ?? []).map((entry) => fromAutomation(entry)),
    ...messages.map(fromMessage),
  ]
    .filter((entry) => entry.on && entry.next !== null && entry.next > now)
    .toSorted((a, b) => (a.next ?? 0) - (b.next ?? 0))
    .slice(0, 3);
  const busy = working.length + jobsOn.length + (leadBusy ? 1 : 0);

  return (
    <>
      <div>
        <h2 className="text-xl font-semibold">
          {jobs.loading && decisions.length === 0
            ? "Checking what needs you…"
            : decisions.length === 0
              ? "Nothing needs you here."
              : `${count(decisions.length, "thing needs", "things need")} you here.`}
        </h2>
        <p className="pt-1 text-muted-foreground">
          {busy === 0 ? "Nobody is working right now." : `${busy} working right now.`}
        </p>
        {failed || jobs.failed ? (
          <p role="alert" className="pt-2 text-warning-foreground">
            Some of the work didn't load, so this may be out of date.
          </p>
        ) : null}
      </div>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <NeedsYou project={project} decisions={decisions} made={made} />
        <div className="flex min-w-0 flex-col gap-5">
          <Part title="Working now" empty="Nobody right now.">
            {[
              ...(leadBusy && lead
                ? [
                    <Line
                      key="lead"
                      busy
                      title={lead.agent.name}
                      side="Talking or handing out work"
                      live={<LiveLine environmentId={environmentId} threadId={lead.threadId} />}
                      onOpen={() => openFactory(router, project)}
                    />,
                  ]
                : []),
              ...jobsOn.map((card) => (
                <Line
                  key={card.task.id}
                  busy
                  title={card.task.title}
                  side={`${card.worker ?? "A worker"}, ${formatAgo(card.startedAt, now)}`}
                  live={
                    card.threadId === null ? null : (
                      <LiveLine environmentId={environmentId} threadId={card.threadId} />
                    )
                  }
                  onOpen={() => openFactory(router, project)}
                />
              )),
              ...working.map((thread) => (
                <Line
                  key={thread.id}
                  busy
                  title={displayTitle(thread.title)}
                  side="Chat"
                  live={<LiveLine environmentId={thread.environmentId} threadId={thread.id} />}
                  onOpen={() => openChat(thread.environmentId, thread.id)}
                />
              )),
            ]}
          </Part>
          <Part title="Finished today" empty="Nothing yet today.">
            {finished.slice(0, 5).map((task) => (
              <Line
                key={task.id}
                title={task.title}
                side={
                  made?.takenOut.has(task.id) ? "Taken out" : clock(timeOf(task.triggerChangedAt))
                }
                onOpen={() => props.show("changes")}
              />
            ))}
          </Part>
          <Part title="Next on a schedule" empty="Nothing runs by itself here.">
            {next.map((entry) => (
              <Line
                key={entry.key}
                title={entry.title}
                side={saysNext(entry.next ?? 0, now)}
                onOpen={() => props.show("schedule")}
              />
            ))}
          </Part>
          {made?.site?.site ? <Online url={made.site.site.url} /> : null}
        </div>
      </div>
    </>
  );
}

function Part(props: {
  readonly title: string;
  readonly empty: string;
  readonly children: ReadonlyArray<ReactNode>;
}) {
  return (
    <section aria-label={props.title}>
      <h3 className="px-2 text-muted-foreground">{props.title}</h3>
      {props.children.length === 0 ? (
        <p className="px-2 pt-1.5">{props.empty}</p>
      ) : (
        <ul className="pt-1">{props.children}</ul>
      )}
    </section>
  );
}

function Line(props: {
  readonly title: string;
  readonly side: string;
  readonly busy?: boolean;
  readonly live?: ReactNode;
  readonly onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={props.onOpen}
        className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <TitleEmoji title={props.title} className="size-5" />
        <span className="min-w-0 flex-1 py-1">
          <span className="block truncate">{props.title}</span>
          {props.live ? <span className="block text-muted-foreground">{props.live}</span> : null}
        </span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{props.side}</span>
        {props.busy ? <Busy /> : null}
      </button>
    </li>
  );
}

/** The first decision, answered right here. The next one follows. With none, the project's page. */
function NeedsYou(props: {
  readonly project: EnvironmentProject;
  readonly decisions: ReadonlyArray<Decision>;
  readonly made: MadeSoFar | null;
}) {
  const { project, made } = props;
  const openChat = useOpenChat();
  const [notice, setNotice] = useState<Notice | null>(null);
  // An answer takes a moment to come back, so an answered question is not asked again.
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [online, setOnline] = useState(false);
  const mark = (decision: Decision) => `${decision.key}@${decision.marker}`;
  const waiting = props.decisions.filter((decision) => !settled.has(mark(decision)));
  const current = waiting[0];
  const done = (next: Notice) => {
    if (current) setSettled((before) => new Set(before).add(mark(current)));
    setNotice(next);
  };
  return (
    <section aria-label="Needs you" className="flex min-w-0 flex-col gap-3">
      {notice ? (
        <NoticeBar
          key={notice.message + (notice.change?.id ?? "")}
          notice={notice}
          onOnline={() => setOnline(true)}
          onUndo={(key) => {
            bringBack(key);
            setSettled(new Set());
            setNotice(null);
          }}
        />
      ) : null}
      {online ? (
        <PutOnline
          projects={[project]}
          start={projectKey(project)}
          onClose={() => setOnline(false)}
        />
      ) : null}
      {current ? (
        <>
          <div className="rounded-xl border border-border bg-card p-4">
            <DecisionDetail
              key={mark(current)}
              decision={current}
              onSettled={(message, added) =>
                done({
                  message,
                  undoKey: null,
                  change: added ?? null,
                  online: added ? projectKey(project) : null,
                })
              }
              onTomorrow={() => {
                putAside(current, { until: tomorrowMorning() });
                done({ message: "I'll ask again tomorrow morning.", undoKey: current.key });
              }}
              onRemove={(reason) => {
                putAside(current, { reason });
                done({ message: "Removed from Home.", undoKey: current.key });
              }}
              openChat={(threadId) => openChat(project.environmentId, threadId)}
            />
          </div>
          {waiting.length > 1 ? (
            <p className="text-center text-muted-foreground">1 of {waiting.length}</p>
          ) : null}
        </>
      ) : made?.site?.page ? (
        <SeeIt
          environmentId={project.environmentId}
          threadId={null}
          page={{ folder: project.workspaceRoot, path: made.site.page }}
          title={project.title}
          version={made.site.digest}
          className="h-[34rem]"
        >
          {made.site.site ? null : (
            <Button size="sm" variant="ghost-muted" onClick={() => setOnline(true)}>
              Put it online
            </Button>
          )}
        </SeeIt>
      ) : made === null ? null : (
        <RunIt
          environmentId={project.environmentId}
          projectId={project.id}
          taskId={null}
          title={project.title}
          canStart={readTasksWebAccess(project.environmentId).canMutateAgents}
          otherwise={
            <p className="rounded-xl border border-dashed border-border p-4 text-muted-foreground">
              Questions and finished work from this project show up here.
            </p>
          }
        />
      )}
    </section>
  );
}

interface MadeSoFar {
  readonly site: SiteState | null;
  /** Finished jobs whose work was taken out again. */
  readonly takenOut: ReadonlySet<string>;
}

/** The project's page and what was taken out of it. Reads again after each change to its jobs. */
function useMadeSoFar(
  project: EnvironmentProject,
  jobs: EnvironmentTasks | undefined,
): MadeSoFar | null {
  const { environmentId, id: projectId } = project;
  const [made, setMade] = useState<MadeSoFar | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the project's computer again after each change there
  useEffect(() => {
    if (jobs === undefined) return;
    let stale = false;
    const { agents } = readTasksWebClient(environmentId);
    void Promise.all([
      agents.siteLook({ projectId }).catch(() => null),
      agents.projectChanges({ projectId }).catch(() => null),
    ]).then(([site, changed]) => {
      if (stale) return;
      const out = (changed?.changes ?? []).flatMap((change) =>
        change.undone && change.taskId !== null ? [change.taskId] : [],
      );
      setMade({ site, takenOut: new Set(out) });
    });
    return () => {
      stale = true;
    };
  }, [environmentId, projectId, jobs]);
  return made;
}

function Online({ url }: { readonly url: string }) {
  return (
    <section aria-label="Online">
      <h3 className="px-2 text-muted-foreground">Online</h3>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="block truncate rounded-lg px-2 py-1.5 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {url}
      </a>
    </section>
  );
}

function Chats(props: {
  readonly chats: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: number;
}) {
  const openChat = useOpenChat();
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const shown = props.chats.filter((thread) =>
    displayTitle(thread.title).toLowerCase().includes(wanted),
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex-1 text-xl font-semibold">
          {props.chats.length === 0
            ? "No chats here yet."
            : `${count(props.chats.length, "chat", "chats")} in this project.`}
        </h2>
        {props.chats.length > 5 ? (
          <Input
            size="sm"
            type="search"
            className="w-56"
            aria-label="Search chats"
            placeholder="Search chats"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}
      </div>
      {shown.length === 0 && props.chats.length > 0 ? (
        <p className="text-muted-foreground">No chat has that in its name.</p>
      ) : null}
      <ul className="-mx-2">
        {shown.map((thread) => {
          const waits = needsYou(thread);
          const works = !waits && isThreadWorking(thread);
          return (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => openChat(thread.environmentId, thread.id)}
                className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-2 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <TitleEmoji title={thread.title} className="size-5" />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {displayTitle(thread.title)}
                </span>
                {works ? <Busy /> : null}
                <span
                  className={cn(
                    "shrink-0",
                    waits ? "text-warning-foreground" : "text-info-foreground",
                  )}
                >
                  {waits ? "Waits for you" : works ? "Working" : null}
                </span>
                <span className="w-10 shrink-0 text-end text-muted-foreground tabular-nums">
                  {formatAgo(thread.updatedAt, props.now)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Schedule({
  project,
  now,
}: {
  readonly project: EnvironmentProject;
  readonly now: number;
}) {
  const router = useRouter();
  const { automations, messages, failed, turn } = useProjectSchedule(project);
  const canChange = readTasksWebAccess(project.environmentId).canMutateAutomations;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (automations === null)
    return (
      <p role={failed ? "alert" : "status"} className="text-muted-foreground">
        {failed ? "This didn't load. Open it again." : "Checking what runs by itself…"}
      </p>
    );
  const all = [...automations.map((entry) => fromAutomation(entry)), ...messages.map(fromMessage)];
  const fresh = automations.filter(({ status }) => status === "draft").length;
  const flip = async (automation: TaskAutomationListItem, on: boolean) => {
    setBusy(automation.id);
    setError(null);
    try {
      await turn(automation, on);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "That didn't save. Try again.",
      );
    }
    setBusy(null);
  };
  return (
    <>
      <div>
        <h2 className="text-xl font-semibold">
          {all.length === 0
            ? "Nothing runs by itself here."
            : `${count(all.length, "thing", "things")} on a schedule here.`}
        </h2>
        <p className="pt-1 text-muted-foreground">
          {all.length === 0
            ? "Ask your lead or a chat for something like: check my page every morning."
            : fresh > 0
              ? `${count(fresh, "is new and waits", "are new and wait")} for you to turn on.`
              : "What is on runs on this project's computer, and only while it is awake and Project X is open."}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-warning-foreground">
          {error}
        </p>
      ) : null}
      {all.length > 0 ? <Week scheduled={all} now={now} /> : null}
      <ul className="divide-y divide-border">
        {automations.map((automation) => (
          <ScheduleRow
            key={automation.id}
            scheduled={fromAutomation(automation)}
            what="Starts a job"
            now={now}
            last={lastJob(automation, now)}
            action={
              <Switch
                aria-label={`Run ${automation.name} by itself`}
                checked={automation.status === "enabled"}
                disabled={!canChange || busy !== null}
                onCheckedChange={(on) => void flip(automation, on)}
              />
            }
          />
        ))}
        {messages.map((task) => (
          <ScheduleRow
            key={task.id}
            scheduled={fromMessage(task)}
            what="Sends a message to a chat"
            now={now}
            last={lastMessage(task, now)}
            action={
              <Button
                size="sm"
                variant="ghost-muted"
                onClick={() => void router.navigate({ to: "/settings/scheduled-tasks" } as never)}
              >
                Change
              </Button>
            }
          />
        ))}
      </ul>
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        onClick={() => openTasksSection(router, "automations")}
      >
        {all.length === 0 ? "Add something" : "Add or change"}
      </Button>
    </>
  );
}

function lastJob(automation: TaskAutomationListItem, now: number): string {
  if (automation.status === "draft") return "New. Turn it on when you're ready.";
  if (automation.lastError) return `Last time it didn't work: ${automation.lastError}`;
  return automation.lastFiredAt === null
    ? "Hasn't run yet"
    : `Last ran ${ago(automation.lastFiredAt, now)}`;
}

function lastMessage(task: ScheduledTask, now: number): string {
  if (task.lastRunStatus === "failed") return "Last time it didn't work";
  return task.lastRunAt === null ? "Hasn't run yet" : `Last ran ${ago(task.lastRunAt, now)}`;
}

const ago = (iso: string, now: number) => {
  const time = formatAgo(iso, now);
  return time === "now" ? "just now" : `${time} ago`;
};

function ScheduleRow(props: {
  readonly scheduled: Scheduled;
  readonly what: string;
  readonly last: string;
  readonly now: number;
  readonly action: ReactNode;
}) {
  const { scheduled } = props;
  const when =
    saysWhen(scheduled) ??
    (scheduled.next === null ? "On its own plan" : `Next: ${saysNext(scheduled.next, props.now)}`);
  return (
    <li className="grid items-center gap-x-4 gap-y-1 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <div className="flex min-w-0 items-center gap-3">
        <TitleEmoji title={scheduled.title} className="size-5" />
        <div className="min-w-0">
          <p className="truncate font-medium">{scheduled.title}</p>
          <p className="text-muted-foreground">{props.what}</p>
        </div>
      </div>
      <div className="min-w-0">
        <p>{when}</p>
        <p className="text-muted-foreground wrap-anywhere">{props.last}</p>
      </div>
      <div className="md:justify-self-end">{props.action}</div>
    </li>
  );
}

function Week(props: { readonly scheduled: ReadonlyArray<Scheduled>; readonly now: number }) {
  return (
    <ol
      aria-label="The next seven days"
      className="grid gap-2 sm:grid-cols-[repeat(7,minmax(7.5rem,1fr))] sm:overflow-x-auto"
    >
      {weekOf(props.scheduled, props.now).map((day, index) => (
        <li
          key={day.start}
          className={cn(
            "flex min-w-0 flex-col gap-2 rounded-xl border p-2.5 sm:min-h-32",
            index === 0 ? "border-foreground/40" : "border-border",
            index > 0 && day.runs.length === 0 && "hidden sm:flex",
          )}
        >
          <p className={index === 0 ? "font-medium" : "text-muted-foreground"}>
            {index === 0
              ? "Today"
              : new Date(day.start).toLocaleDateString(undefined, {
                  weekday: "short",
                  day: "numeric",
                })}
          </p>
          {day.runs.length === 0 ? <p className="text-muted-foreground">Nothing</p> : null}
          {day.runs.map((run) => (
            <div key={run.key} className="rounded-lg bg-foreground/6 px-2 py-1.5">
              <p className="line-clamp-2 wrap-anywhere">{run.title}</p>
              <p className="text-xs text-muted-foreground">{clock(run.at)}</p>
            </div>
          ))}
        </li>
      ))}
    </ol>
  );
}
