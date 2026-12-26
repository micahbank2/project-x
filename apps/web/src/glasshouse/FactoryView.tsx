import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { Bot } from "@t3tools/tasks-contracts/v1";
import { BotAvatar, useBotSectionLists, useBotStatus } from "@t3tools/tasks-web/botData";
import { useNavigate } from "@tanstack/react-router";
import { CheckIcon, MaximizeIcon, PauseIcon, PlayIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import * as Schema from "effect/Schema";

import { Button } from "../components/ui/button";
import { Dialog, DialogPopup } from "../components/ui/dialog";
import { SidebarInset } from "../components/ui/sidebar";
import WorkflowThreadPane from "../components/workflows/WorkflowThreadPane";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { boardOf, doneToday, type JobCard } from "./factory";
import { decisionsOf, whyHere, type Decision } from "./inbox";
import { HeaderProjectSelect, isRealProject, projectKey } from "./ProjectPicker";
import { isLead, LeadForm } from "./SetUpLead";
import { formatAgo } from "./time";
import { TitleEmoji } from "./TitleEmoji";
import { useFactoryFacts } from "./useFactoryFacts";
import { useNow } from "./useNow";
import { useWorkerTasks } from "./useWorkerTasks";

const PROJECT_KEY = "project-x.factory.project";
const DONE_SHOWN = 3;

/** One project's work, live: its lead on the left, every job by where it stands on the right. */
export function FactoryView({ viewSwitch }: { readonly viewSwitch: ReactNode }) {
  const projects = useProjects().filter(isRealProject);
  const lists = useBotSectionLists([...new Set(projects.map((project) => project.environmentId))]);
  const [stored, setStored] = useLocalStorage(PROJECT_KEY, "", Schema.String);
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
      <Frame header={viewSwitch}>
        <p className="p-6 text-sm text-muted-foreground">
          Add a project first. Its work shows up here.
        </p>
      </Frame>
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
      picker={<HeaderProjectSelect projects={projects} project={project} onPick={setStored} />}
    />
  );
}

function Frame(props: { readonly header: ReactNode; readonly children: ReactNode }) {
  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <WorkspacePageHeader
        electron={isElectron}
        className="@container/tasks-header border-b border-border"
      >
        {props.header}
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">{props.children}</div>
    </SidebarInset>
  );
}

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
  const [switching, setSwitching] = useState(false);
  // On a narrow window the lead and the board take turns.
  const [talking, setTalking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const board = boardOf({
    environmentId,
    projectId: project.id,
    tasks: here?.tasks ?? [],
    decisions: decisionsOf({ threads, projects: [project], tasks: here ? [here] : [] }),
    workers: facts.workers,
    runs: facts.runs,
  });
  const done = doneToday(facts.done, here?.unadded ?? new Set(), now);
  const paused = facts.paused === true;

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

  return (
    <Frame
      header={
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="shrink-0">{props.viewSwitch}</div>
            {props.picker}
          </div>
          <p
            role="status"
            className="hidden min-w-0 truncate text-sm text-muted-foreground lg:block"
          >
            {board.working > 0 ? (
              <span className="text-info-foreground">{board.working} working</span>
            ) : null}
            {paused ? (
              <span className={cn(board.working > 0 && "ms-3")}>Paused. Nothing new starts.</span>
            ) : null}
          </p>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 xl:hidden"
            onClick={() => setTalking(!talking)}
          >
            {talking ? "See the work" : "Talk to the lead"}
          </Button>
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
        className={cn(
          "min-h-0 w-full flex-col border-border xl:flex xl:w-1/3 xl:max-w-96 xl:min-w-80 xl:border-e",
          talking ? "flex" : "hidden",
        )}
      >
        {lead ? (
          <LeadPane key={lead.agent.id} project={project} lead={lead} />
        ) : props.leadsLoaded ? (
          <NoLead project={project} />
        ) : null}
      </aside>
      <div
        className={cn(
          "min-h-0 min-w-0 flex-1 overflow-auto px-4 pt-3 pb-10",
          talking && "hidden xl:block",
        )}
      >
        {error || failed || jobs.failed ? (
          <p role="alert" className="pb-3 text-sm text-warning-foreground">
            {error ?? "Some of the work didn't load, so this may be out of date."}
          </p>
        ) : null}
        <div className="grid min-w-2xl grid-cols-4 gap-3">
          <Column title="Queued" count={board.queued.length}>
            {board.queued.map((card) => (
              <JobTile
                key={card.task.id}
                project={project}
                card={card}
                line={queuedLine(card, paused)}
              />
            ))}
          </Column>
          <Column title="Building" count={board.building.length}>
            {board.building.map((card) => (
              <JobTile
                key={card.task.id}
                project={project}
                card={card}
                line={busyLine(card, now)}
              />
            ))}
          </Column>
          <Column title="Checking" count={board.checking.length}>
            {board.checking.map((card) => (
              <JobTile
                key={card.task.id}
                project={project}
                card={card}
                line={busyLine(card, now)}
              />
            ))}
          </Column>
          <Column title="Needs you" count={board.needsYou.length}>
            {board.needsYou.map((decision) => (
              <DecisionTile key={decision.key} decision={decision} />
            ))}
          </Column>
        </div>
        {here === undefined ? (
          <p role="status" className="pt-4 text-sm text-muted-foreground">
            {jobs.loading ? "Checking your workers…" : "This project's jobs aren't available now."}
          </p>
        ) : null}
        <DoneToday tasks={done} now={now} />
      </div>
    </Frame>
  );
}

/** Says only what is known: which worker takes it, and what it waits for. */
function queuedLine(card: JobCard, paused: boolean): string {
  if (paused) return "Waits until you start again";
  if (card.worker === null) return "No worker has it yet";
  return card.behind ? `Waits for ${card.worker}` : `For ${card.worker}`;
}

function busyLine(card: JobCard, now: number): string {
  if (card.startedAt === null) return "Nobody is on it right now";
  const time = formatAgo(card.startedAt, now);
  return `${card.worker ?? "A worker"}, ${time === "now" ? "just started" : time}`;
}

function Column(props: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={props.title} className="min-w-0">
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
  readonly waiting?: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onOpen}
      className={cn(
        "flex w-full cursor-pointer gap-2 rounded-xl border px-3 py-2.5 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.waiting
          ? "border-warning/30 bg-warning-surface"
          : "border-border bg-card hover:bg-sidebar-row-hover",
      )}
    >
      <TitleEmoji title={props.title} className="size-5" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium wrap-anywhere">{props.title}</span>
        <span
          className={cn(
            "mt-1 block text-xs wrap-anywhere",
            props.waiting ? "text-warning-foreground" : "text-muted-foreground",
          )}
        >
          {props.line}
        </span>
      </span>
    </button>
  );
}

function JobTile(props: {
  readonly project: EnvironmentProject;
  readonly card: JobCard;
  readonly line: string;
}) {
  const navigate = useNavigate();
  const { task } = props.card;
  return (
    <Tile
      title={task.title}
      line={props.line}
      onOpen={() =>
        void navigate({
          to: "/tasks",
          search: { task: `${props.project.environmentId}:${task.id}` },
        } as never)
      }
    />
  );
}

function DecisionTile({ decision }: { readonly decision: Decision }) {
  const navigate = useNavigate();
  return (
    <Tile
      waiting
      title={decision.title}
      line={whyHere(decision).short}
      onOpen={() => void navigate({ to: "/home", search: { decision: decision.key } } as never)}
    />
  );
}

function DoneToday(props: { readonly tasks: ReturnType<typeof doneToday>; readonly now: number }) {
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
          <li key={task.id} className="flex min-h-10 items-center gap-2 px-1 text-sm">
            <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
            <TitleEmoji title={task.title} className="size-5" />
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {formatAgo(task.triggerChangedAt, props.now)}
            </span>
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
