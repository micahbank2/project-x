import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { taskHistoryRecords } from "@t3tools/tasks-client/taskHistory";
import {
  TASK_STATUS_CHANGED_EVENT,
  type TaskAgentRun,
  type TaskId,
} from "@t3tools/tasks-contracts/v1";
import { readTasksWebClient } from "@t3tools/tasks-web/environment";
import { Atom } from "effect/reactivity";
import { BookOpenIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "../components/ui/button";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { Busy } from "./Busy";
import { type StoryChapter, type StoryMove, tellStory } from "./story";

const PARTS_SHOWN = 5;
const TURNS_SHOWN = 4;

/** The chats of one job, read together. The key holds the computer first, then the chats. */
const chatsAtom = Atom.family((key: string) => {
  const [environmentId, ...threadIds] = key.split("\n");
  return Atom.make((get) =>
    threadIds.map((threadId) => {
      const ref = scopeThreadRef(environmentId as EnvironmentId, threadId as ThreadId);
      return {
        threadId,
        status: get(environmentThreadDetails.statusAtom(ref)),
        history: get(environmentThreadDetails.historyAtom(ref)),
        rows: get(environmentThreadDetails.visibleTurnItemsAtom(ref)),
      };
    }),
  );
});

interface Facts {
  readonly runs: ReadonlyArray<TaskAgentRun>;
  readonly names: ReadonlyMap<string, string>;
  readonly moves: ReadonlyArray<StoryMove>;
}

/** A closed button on a job. It reads nothing until it is opened. */
export function StoryView(props: {
  readonly environmentId: EnvironmentId;
  readonly taskId: TaskId;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button
        size="sm"
        variant="ghost-muted"
        className="-ms-2.5 self-start"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <BookOpenIcon />
        {open ? "Close the story" : "How it got made"}
      </Button>
      {open ? <Story {...props} /> : null}
    </div>
  );
}

function Story(props: { readonly environmentId: EnvironmentId; readonly taskId: TaskId }) {
  const { environmentId, taskId } = props;
  const [facts, setFacts] = useState<Facts | "failed" | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the computer who worked on the job
  useEffect(() => {
    let current = true;
    const { agents, tasks } = readTasksWebClient(environmentId);
    Promise.all([
      agents.searchRuns({ taskId, limit: 50 }),
      agents.search({ limit: 200 }).catch(() => ({ agents: [] })),
      tasks
        .events({ taskId, kinds: [TASK_STATUS_CHANGED_EVENT], limit: 50 })
        .catch(() => ({ events: [] })),
    ]).then(
      ([{ runs }, found, { events }]) =>
        current &&
        setFacts({
          runs,
          names: new Map(found.agents.map(({ id, name }) => [id, name])),
          moves: taskHistoryRecords(events).flatMap((record) =>
            record.kind === "status" && record.actor.type === "agent-run"
              ? [{ agentRunId: record.actor.agentRunId, to: record.to, at: record.at }]
              : [],
          ),
        }),
      () => current && setFacts("failed"),
    );
    return () => {
      current = false;
    };
  }, [environmentId, taskId]);

  if (facts === "failed")
    return <Says alert>The story didn't load. Close it and open it again.</Says>;
  if (facts === null) return <Reading />;
  if (facts.runs.length === 0) return <Says>No worker was on this job, so there is no story.</Says>;
  return <Told environmentId={environmentId} facts={facts} />;
}

function Told(props: { readonly environmentId: EnvironmentId; readonly facts: Facts }) {
  const { environmentId, facts } = props;
  const threadIds = [...new Set(facts.runs.map(({ threadId }) => String(threadId)))].toSorted();
  const chats = useAtomValue(chatsAtom([environmentId, ...threadIds].join("\n")));
  const load = useAtomCommand(threadEnvironment.loadEarlierHistory, { reportFailure: false });
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  // A finished chat folds its steps away. Each fold opens one page at a time.
  const missing = chats.flatMap(({ threadId, history, rows }) => {
    const fold = rows.find(({ item }) => item.deferredWork !== undefined);
    if (fold !== undefined)
      return [`${threadId}\n${fold.sourceItemId}\n${fold.item.deferredWork?.cursor}`];
    return history.hasMoreHistory && !history.loading
      ? [`${threadId}\n\n${history.historyCursor}`]
      : [];
  })[0];
  const loadNext = useEffectEvent((next: string) => {
    const [threadId, workAnchorId] = next.split("\n");
    return load({
      environmentId,
      input: {
        threadId: threadId as ThreadId,
        ...(workAnchorId ? { workAnchorId } : { throughStart: true }),
      },
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the next folded page of a finished chat
  useEffect(() => {
    if (missing === undefined) return;
    void loadNext(missing).then((result) => {
      if (result._tag === "Failure" || result.value._tag === "error") setFailed(true);
    });
  }, [missing]);

  const reading =
    !failed &&
    (missing !== undefined ||
      chats.some(({ history, rows, status }) =>
        rows.length === 0 ? status !== "deleted" && status !== "live" : history.loading,
      ));
  if (reading) return <Reading />;

  const story = tellStory(
    facts.runs,
    new Map(chats.map(({ threadId, rows }) => [threadId, rows.map(({ item }) => item)])),
    facts.names,
    facts.moves,
  );
  if (story.chapters.length === 0)
    return <Says>The workers' chats are gone, so there is no story to tell.</Says>;
  // One more than fits is shown too, because a button takes the same room.
  const early =
    all || story.chapters.length <= TURNS_SHOWN + 1 ? 0 : story.chapters.length - TURNS_SHOWN;
  return (
    <section
      aria-label="How it got made"
      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-3.5"
    >
      <p className="font-medium">
        {story.workers === 1 ? "1 worker" : `${story.workers} workers`}, about {story.minutes}{" "}
        {story.minutes === 1 ? "minute" : "minutes"}.
        {story.fixed > 0
          ? ` ${story.fixed === 1 ? "One thing" : `${story.fixed} things`} went wrong and got fixed on the way.`
          : null}
      </p>
      {failed ? (
        <p role="alert" className="text-warning-foreground">
          Some steps didn't load, so parts of the story may be missing.
        </p>
      ) : null}
      {early > 0 ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="-ms-2.5 -my-1 self-start"
          onClick={() => setAll(true)}
        >
          Show the {early} turns before this
        </Button>
      ) : null}
      <ol className="flex flex-col gap-5">
        {story.chapters.slice(early).map((chapter) => (
          <Chapter key={chapter.key} chapter={chapter} />
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">
        Told from the steps that were recorded. A step that can't be put in plain words is left out.
        Words in quotes are the worker's own.
      </p>
    </section>
  );
}

const ROLE = {
  builder: ["🔨", "worked on it", "worked on it again"],
  checker: ["🔍", "read it over", "read it over again"],
  tester: ["🧪", "tried it out", "tried it again"],
} as const;

function Chapter({ chapter }: { readonly chapter: StoryChapter }) {
  const [all, setAll] = useState(false);
  const { parts, role, sentBack } = chapter;
  const [emoji, does, doesAgain] = ROLE[role];
  const shown = all ? parts : parts.slice(0, PARTS_SHOWN);
  return (
    <li className="flex gap-2.5">
      <span aria-hidden>{emoji}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="flex gap-2 font-medium">
          <span className="min-w-0 flex-1 wrap-anywhere">
            {chapter.who} {chapter.again ? doesAgain : does}
          </span>
          <span className="shrink-0 font-normal text-muted-foreground tabular-nums">
            {chapter.minutes} min
          </span>
        </h3>
        {sentBack ? (
          <p className="text-muted-foreground wrap-anywhere">Sent back with: “{sentBack}”</p>
        ) : null}
        <ul className="flex flex-col gap-2.5 border-s border-border ps-3">
          {shown.map((part, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- parts never reorder and two may read alike
            <li key={index} className="flex flex-col gap-1">
              {part.said ? <p className="wrap-anywhere">“{part.said}”</p> : null}
              {part.did.map((deed) => (
                <p key={deed.says} className="flex gap-2 text-muted-foreground">
                  <span aria-hidden>{deed.emoji}</span>
                  <span className="min-w-0 wrap-anywhere">
                    {deed.says}
                    {deed.failed ? (
                      <span className="text-warning-foreground"> (didn't work)</span>
                    ) : null}
                  </span>
                </p>
              ))}
            </li>
          ))}
        </ul>
        {parts.length > shown.length ? (
          <Button
            size="sm"
            variant="ghost-muted"
            className="-ms-2.5 self-start"
            onClick={() => setAll(true)}
          >
            Show {parts.length - shown.length} more
          </Button>
        ) : null}
        {chapter.changed ? (
          <p className="flex gap-2 wrap-anywhere">
            <span aria-hidden>✏️</span>
            In all, it changed {chapter.changed}.
          </p>
        ) : null}
        {chapter.verdict ? <p>{chapter.verdict}</p> : null}
        {chapter.ended ? <p className="wrap-anywhere">In the end: “{chapter.ended}”</p> : null}
      </div>
    </li>
  );
}

const Reading = () => (
  <p role="status" className="flex items-center gap-2 text-muted-foreground">
    <Busy /> Reading what happened…
  </p>
);

const Says = (props: { readonly children: string; readonly alert?: boolean }) => (
  <p
    role={props.alert ? "alert" : undefined}
    className={props.alert ? "text-warning-foreground" : "text-muted-foreground"}
  >
    {props.children}
  </p>
);
