import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { ThreadId } from "@t3tools/contracts";
import type { Bot, FactoryRole } from "@t3tools/tasks-contracts/v1";
import { BotAvatar, useBotSectionLists, useBotStatus } from "@t3tools/tasks-web/botData";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { CheckIcon, MaximizeIcon, PauseIcon, PlayIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import * as Schema from "effect/Schema";

import { Button } from "../components/ui/button";
import { Dialog, DialogPopup } from "../components/ui/dialog";
import WorkflowThreadPane from "../components/workflows/WorkflowThreadPane";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { WORKER_LOOKS } from "./botFaces";
import { boardOf, doneToday, type JobCard } from "./factory";
import { ChangesView } from "./ChangesView";
import { decisionsOf, whyHere, type Decision } from "./inbox";
import { Busy } from "./Busy";
import { FACTORY_PROJECT_KEY } from "./openProject";
import { LiveLine } from "./LiveCard";
import { OpenJob } from "./OpenJob";
import { FactoryFrame } from "./FactoryFrame";
import { FactorySetUp } from "./FactorySetUp";
import { PanelEdge, usePanelWidth } from "./PanelEdge";
import { HeaderProjectSelect, isRealProject, projectKey } from "./ProjectPicker";
import { isLead, LeadForm } from "./SetUpLead";
import { formatAgo } from "./time";
import { TicketList } from "./TicketList";
import { TitleEmoji } from "./TitleEmoji";
import { useFactoryFacts } from "./useFactoryFacts";
import { useNow } from "./useNow";
import { useWorkerTasks } from "./useWorkerTasks";

const DONE_SHOWN = 3;
/** The job panel wants a chat to belong to, and a project without a lead has none to give. */
const NO_CHAT = ThreadId.make("factory");

/** One project's work, live: its lead on the left, every job by where it stands on the right. */
export function FactoryView({ viewSwitch }: { readonly viewSwitch: ReactNode }) {
  const projects = useProjects().filter(isRealProject);
  const lists = useBotSectionLists([...new Set(projects.map((project) => project.environmentId))]);
  const [stored, setStored] = useLocalStorage(FACTORY_PROJECT_KEY, "", Schema.String);
  const [, openJob] = useOpenJob();
  const leadOf = (project: EnvironmentProject) =>
    lists
      .find(({ environmentId }) => environmentId === project.environmentId)
      ?.bots.find((bot) => bot.projectId === project.id && isLead(bot)) ?? null;
  const project =
    projects.find((entry) => projectKey(entry) === stored) ??
    projects.find((entry) => leadOf(entry) !== null) ??
    projects[0];
  if (project === undefined)
    return (
      <FactoryFrame header={viewSwitch}>
        <p className="p-6 text-sm text-muted-foreground">
          Add a project first. Its work shows up here.
        </p>
      </FactoryFrame>
    );
  return (
    <ProjectFactory
      key={projectKey(project)}
      project={project}
      lead={leadOf(project)}
      leadsLoaded={lists.some(
        (list) => list.environmentId === project.environmentId && list.loaded,
      )}
      viewSwitch={viewSwitch}
      picker={
        <HeaderProjectSelect
          projects={projects}
          project={project}
          onPick={(key) => {
            setStored(key);
            openJob(null);
          }}
        />
      }
    />
  );
}

/** The open card, kept in the address so that coming back from a chat finds it open. */
function useOpenJob(): [string | null, (job: string | null) => void] {
  const navigate = useNavigate();
  const job = useLocation({
    select: (location) => (location.search as { readonly job?: unknown }).job,
  });
  return [
    typeof job === "string" ? job : null,
    (next) =>
      void navigate({
        to: "/tasks",
        search: next === null ? {} : { job: next },
        replace: true,
      } as never),
  ];
}

const jobOf = (decision: Decision): string =>
  decision.source === "task" ? decision.task.id : decision.key;

function ProjectFactory(props: {
  readonly project: EnvironmentProject;
  readonly lead: Bot | null;
  readonly leadsLoaded: boolean;
  readonly viewSwitch: ReactNode;
  readonly picker: ReactNode;
}) {
  const { project, lead } = props;
  const { environmentId } = project;
  const threads = useVisibleThreadShells();
  const jobs = useWorkerTasks();
  const here = jobs.environments.find((entry) => entry.environmentId === environmentId);
  const now = useNow();
  const { facts, failed, canPause, setPaused } = useFactoryFacts(environmentId, project.id, here);
  const leadBusy = useBotStatus(environmentId, lead ?? undefined).state === "working";
  const [switching, setSwitching] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [lookingBack, setLookingBack] = useState(false);
  // On a narrow window the lead and the board take turns.
  const [talking, setTalking] = useState(false);
  const leadWidth = usePanelWidth("factory.lead");
  const jobWidth = usePanelWidth("factory.job");
  const [error, setError] = useState<string | null>(null);

  const board = boardOf({
    environmentId,
    projectId: project.id,
    tasks: here?.tasks ?? [],
    decisions: decisionsOf({ threads, projects: [project], tasks: here ? [here] : [], now }),
    workers: facts.workers,
    runs: facts.runs,
  });
  const done = doneToday(facts.done, here?.unadded ?? new Set(), now);
  const paused = facts.paused === true;
  // While this shows, closing the app cuts somebody off.
  const busy = leadBusy
    ? board.working > 0
      ? `Lead and ${board.working} working`
      : "Lead working"
    : board.working > 0
      ? `${board.working} working`
      : null;

  const [opened, openJob] = useOpenJob();
  const decision = board.needsYou.find((entry) => jobOf(entry) === opened) ?? null;
  const task = [...(here?.tasks ?? []), ...facts.done].find(({ id }) => id === opened);
  // A question asked in a chat has no job behind it.
  const openedTask = opened === null || opened.startsWith("chat:") ? null : opened;
  const liveOf = (card: JobCard) =>
    card.threadId === null ? null : (
      <LiveLine environmentId={environmentId} threadId={card.threadId} />
    );
  const openedCard =
    [...board.building, ...board.checking].find((card) => card.task.id === opened) ?? null;
  const toggle = (job: string) => openJob(job === opened ? null : job);

  const switchPause = async () => {
    setSwitching(true);
    setError(null);
    try {
      await setPaused(!paused);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "That didn't work. Try again.",
      );
    }
    setSwitching(false);
  };

  const title = (
    <>
      <div className="shrink-0">{props.viewSwitch}</div>
      {props.picker}
    </>
  );
  if (settingUp)
    return <FactorySetUp project={project} title={title} onClose={() => setSettingUp(false)} />;
  if (lookingBack)
    return <ChangesView project={project} title={title} onClose={() => setLookingBack(false)} />;
  return (
    <FactoryFrame
      header={
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2">{title}</div>
          <p
            role="status"
            className="hidden min-w-0 truncate text-sm text-muted-foreground lg:block"
          >
            {busy ? <span className="text-info-foreground">{busy}</span> : null}
            {paused ? (
              <span className={cn(busy && "ms-3")}>Paused. Nothing new starts.</span>
            ) : null}
          </p>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 xl:hidden"
            onClick={() => {
              setTalking(!talking);
              openJob(null);
            }}
          >
            {talking ? "See the work" : "Talk to the lead"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="hidden shrink-0 md:inline-flex"
            title="What went into this project, with undo"
            onClick={() => setLookingBack(true)}
          >
            Changes
          </Button>
          {facts.canSetUp ? (
            <Button
              size="sm"
              variant="outline"
              className="hidden shrink-0 md:inline-flex"
              title="Who builds, who checks, and which AI each one uses"
              onClick={() => setSettingUp(true)}
            >
              Set up
            </Button>
          ) : null}
          {facts.paused !== null && canPause ? (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={switching}
              title={
                paused
                  ? "Jobs that waited start now."
                  : "Jobs already running finish. New ones wait."
              }
              onClick={() => void switchPause()}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
              {paused ? "Start again" : "Pause"}
            </Button>
          ) : null}
        </>
      }
    >
      <aside
        aria-label="Lead"
        style={leadWidth.style}
        className={cn(
          "min-h-0 w-full flex-col border-border xl:flex xl:min-w-70 xl:border-e",
          opened === null
            ? "xl:w-[var(--panel-width,24rem)]"
            : "xl:w-[var(--panel-width,20rem)] 2xl:w-[var(--panel-width,24rem)]",
          talking ? "flex" : "hidden",
        )}
      >
        {lead ? (
          <LeadPane key={lead.agent.id} project={project} lead={lead} />
        ) : props.leadsLoaded ? (
          <NoLead project={project} />
        ) : null}
      </aside>
      <PanelEdge
        panel={leadWidth}
        of="previous"
        label="Resize the lead's chat"
        min={280}
        rest={240}
        className="hidden xl:block"
      />
      <div
        className={cn(
          "@container/board min-h-0 min-w-0 flex-1 lg:min-w-60 overflow-auto px-4 pt-3 pb-10",
          opened !== null && "hidden lg:block",
          talking && "hidden xl:block",
        )}
      >
        {error || failed || jobs.failed ? (
          <p role="alert" className="pb-3 text-sm text-warning-foreground">
            {error ?? "Some of the work didn't load, so this may be out of date."}
          </p>
        ) : null}
        <div className="grid gap-3 @2xl/board:grid-cols-4">
          <Column title="Queued" count={board.queued.length}>
            {board.queued.map((card) => (
              <Tile
                key={card.task.id}
                title={card.task.title}
                line={queuedLine(card, paused)}
                role={card.role}
                open={card.task.id === opened}
                onOpen={() => toggle(card.task.id)}
              />
            ))}
          </Column>
          <Column title="Building" count={board.building.length}>
            {board.building.map((card) => (
              <Tile
                key={card.task.id}
                title={card.task.title}
                line={busyLine(card, now)}
                role={card.role}
                busy={card.startedAt !== null}
                live={liveOf(card)}
                open={card.task.id === opened}
                onOpen={() => toggle(card.task.id)}
              />
            ))}
          </Column>
          <Column title="Checking" count={board.checking.length}>
            {board.checking.map((card) => (
              <Tile
                key={card.task.id}
                title={card.task.title}
                line={checkingLine(card, now, paused)}
                role={card.role}
                busy={card.startedAt !== null}
                live={liveOf(card)}
                open={card.task.id === opened}
                onOpen={() => toggle(card.task.id)}
              />
            ))}
          </Column>
          <Column title="Needs you" count={board.needsYou.length} first>
            {board.needsYou.map((entry) => (
              <Tile
                key={entry.key}
                waiting
                title={entry.title}
                line={whyHere(entry).short}
                open={jobOf(entry) === opened}
                onOpen={() => toggle(jobOf(entry))}
              />
            ))}
          </Column>
        </div>
        {here === undefined ? (
          <p role="status" className="pt-4 text-sm text-muted-foreground">
            {jobs.loading ? "Checking your workers…" : "This project's jobs aren't available now."}
          </p>
        ) : null}
        <TicketList
          environmentId={environmentId}
          projectId={project.id}
          hasLead={lead !== null}
          now={now}
        />
        <DoneToday tasks={done} now={now} opened={opened} onOpen={toggle} />
      </div>
      {opened === null ? null : (
        <PanelEdge
          panel={jobWidth}
          of="next"
          label="Resize the job"
          min={320}
          rest={240}
          className="hidden lg:block"
        />
      )}
      {opened === null ? null : (
        <OpenJob
          key={opened}
          style={jobWidth.style}
          project={project}
          chatId={lead?.threadId ?? NO_CHAT}
          taskId={openedTask}
          title={decision?.title ?? task?.title ?? "Job"}
          decision={decision}
          working={openedCard}
          finished={facts.done.find(({ id }) => id === opened)?.id ?? null}
          onClose={() => openJob(null)}
        />
      )}
    </FactoryFrame>
  );
}

/** Says only what is known: which worker takes it, and what it waits for. */
function queuedLine(card: JobCard, paused: boolean): string {
  if (paused) return "Waits until you start again";
  if (card.worker === null) return "No worker has it yet";
  return card.behind ? `Waits for ${card.worker}` : `For ${card.worker}`;
}

function checkingLine(card: JobCard, now: number, paused: boolean): string {
  if (card.startedAt !== null) return busyLine(card, now);
  if (paused) return "Waits until you start again";
  return card.worker === null ? "Nobody checks this yet" : `Waits for the ${card.worker}`;
}

function busyLine(card: JobCard, now: number): string {
  if (card.startedAt === null) return "Nobody is on it right now";
  const time = formatAgo(card.startedAt, now);
  return `${card.worker ?? "A worker"}, ${time === "now" ? "just started" : time}`;
}

function Column(props: {
  readonly title: string;
  readonly count: number;
  /** On top where the columns stack. */
  readonly first?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <section
      aria-label={props.title}
      className={cn(
        "min-w-0 @2xl/board:order-none @2xl/board:block",
        props.first && "order-first",
        props.count === 0 && "hidden",
      )}
    >
      <div className="flex h-8 items-center justify-between px-1 text-sm text-muted-foreground">
        <h2>{props.title}</h2>
        <span className="tabular-nums">{props.count}</span>
      </div>
      <div className="flex flex-col gap-2 pt-1">{props.children}</div>
    </section>
  );
}

function Tile(props: {
  readonly title: string;
  readonly line: string;
  readonly role?: FactoryRole | null;
  readonly waiting?: boolean;
  readonly busy?: boolean;
  readonly live?: ReactNode;
  readonly open: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={props.open}
      onClick={props.onOpen}
      className={cn(
        "flex w-full cursor-pointer gap-2 rounded-xl border px-3 py-2.5 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.waiting
          ? "border-warning/30 bg-warning-surface"
          : "border-border bg-card hover:bg-sidebar-row-hover",
        props.open && (props.waiting ? "border-warning" : "border-foreground/40"),
      )}
    >
      <TitleEmoji title={props.title} className="size-5" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium wrap-anywhere">{props.title}</span>
        <span
          className={cn(
            "mt-1 flex items-center gap-1.5 text-xs wrap-anywhere",
            props.waiting ? "text-warning-foreground" : "text-muted-foreground",
            // The face sits under the title's emoji, so its words line up with the title.
            props.role && "-ms-7.5",
          )}
        >
          {props.role ? (
            <BotAvatar
              id={props.role}
              appearance={WORKER_LOOKS[props.role]}
              state="idle"
              size={20}
            />
          ) : null}
          <span className="min-w-0">{props.line}</span>
        </span>
        {props.live ? <span className="mt-1 block">{props.live}</span> : null}
      </span>
      {props.busy ? <Busy /> : null}
    </button>
  );
}

function DoneToday(props: {
  readonly tasks: ReturnType<typeof doneToday>;
  readonly now: number;
  readonly opened: string | null;
  readonly onOpen: (job: string) => void;
}) {
  const [all, setAll] = useState(false);
  const { tasks } = props;
  if (tasks.length === 0) return null;
  const shown = all ? tasks : tasks.slice(0, DONE_SHOWN);
  return (
    <section aria-label="Done today" className="pt-8">
      <div className="flex h-8 items-center justify-between px-1 text-sm text-muted-foreground">
        <h2>Done today</h2>
        <span className="tabular-nums">{tasks.length}</span>
      </div>
      <ul>
        {shown.map((task) => (
          <li key={task.id}>
            <button
              type="button"
              aria-expanded={task.id === props.opened}
              onClick={() => props.onOpen(task.id)}
              className={cn(
                "flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-1 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                task.id === props.opened ? "bg-sidebar-row-selected" : "hover:bg-sidebar-row-hover",
              )}
            >
              <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
              <TitleEmoji title={task.title} className="size-5" />
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatAgo(task.triggerChangedAt, props.now)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {tasks.length > shown.length ? (
        <Button size="sm" variant="ghost-muted" onClick={() => setAll(true)}>
          Show {tasks.length - shown.length} more
        </Button>
      ) : null}
    </section>
  );
}

function LeadPane(props: { readonly project: EnvironmentProject; readonly lead: Bot }) {
  const { project, lead } = props;
  const navigate = useNavigate();
  const { state } = useBotStatus(project.environmentId, lead);
  const chat = scopeThreadRef(project.environmentId, lead.threadId);
  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 ps-4 pe-2 text-sm">
        <BotAvatar id={lead.agent.id} appearance={lead.appearance} state={state} size={24} />
        <h2 className="min-w-0 truncate font-medium">{lead.agent.name}</h2>
        <p className="min-w-0 flex-1 truncate text-muted-foreground">Hands out the work</p>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label="Open the lead's full chat"
          title="Open the full chat"
          onClick={() =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(chat),
            })
          }
        >
          <MaximizeIcon />
        </Button>
      </div>
      <WorkflowThreadPane viaEnvironmentId={project.environmentId} threadRef={chat} />
    </>
  );
}

function NoLead({ project }: { readonly project: EnvironmentProject }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3 p-4 text-sm">
      <h2 className="font-medium">No lead here yet</h2>
      <p className="text-muted-foreground">
        A lead takes what you want, splits it into jobs and hands them out. You talk to it right
        here.
      </p>
      <Button size="sm" onClick={() => setOpen(true)}>
        Set up a lead
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <LeadForm projects={[project]} stay onClose={() => setOpen(false)} />
        </DialogPopup>
      </Dialog>
    </div>
  );
}
