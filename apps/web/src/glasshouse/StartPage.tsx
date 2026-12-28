import { useAtomValue } from "@effect/atom-react";
import { plainErrorSentence } from "@t3tools/client-runtime/errors";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { DEFAULT_RUNTIME_MODE, type EnvironmentId, type ScopedThreadRef } from "@t3tools/contracts";
import { useBotSectionLists } from "@t3tools/tasks-web/botData";
import { readTasksWebClient } from "@t3tools/tasks-web/environment";
import { useLocation, useRouter } from "@tanstack/react-router";
import { CheckIcon, ClockIcon, type LucideIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { AssistantMessageMarkdown } from "../components/chat/AssistantMessageMarkdown";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn, newMessageId } from "../lib/utils";
import { resolveDefaultProviderModelSelection } from "../providerInstances";
import { selectAddedProjectInSidebar } from "../sidebarProjects/sidebarProjectScope";
import {
  useProjects,
  useThreadProjection,
  useThreadShell,
  waitForProject,
} from "../state/entities";
import { useEnvironmentProviders, useEnvironments } from "../state/environments";
import { projectEnvironment } from "../state/projects";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { Busy } from "./Busy";
import { failureMessage, OwnAnswer, QuestionAnswers } from "./DecisionDetail";
import { suggestedSetup } from "./factory";
import { FactoryFrame } from "./FactoryFrame";
import {
  type IdeaCheck,
  ideaMessage,
  type IdeaTalk,
  IDEAS_KEY,
  NO_IDEAS,
  readTalk,
  type SavedIdea,
  SavedIdeas,
  splitWhy,
  type Stage,
  startStage,
  YES_MAKE_THE_PLAN,
  YOU_DECIDE,
} from "./idea";
import { openFactory, openIdea, openProjectPage, projectKey } from "./openProject";
import { createLead, isLead } from "./SetUpLead";
import { TitleEmoji } from "./TitleEmoji";

const STEPS = ["Your idea", "A few questions", "Did I get it right?", "The plan"] as const;

const useIdeas = () => useLocalStorage(IDEAS_KEY, NO_IDEAS, SavedIdeas);

/** From a rough idea to a plan in stages: the lead asks, says what it understood, then plans. */
export function StartPage() {
  const { project: chosen } = useLocation({
    select: (location) => location.search as { readonly project?: unknown },
  });
  const project = useProjects().find((entry) => projectKey(entry) === chosen);
  if (chosen === undefined) return <NewIdea />;
  if (project === undefined)
    return (
      <Steps step={0} leave={null}>
        <p role="status" className="text-muted-foreground">
          This project isn't available right now.
        </p>
      </Steps>
    );
  return <Interview key={projectKey(project)} project={project} />;
}

function Steps(props: {
  readonly step: number;
  readonly leave: (() => void) | null;
  readonly children: ReactNode;
}) {
  return (
    <FactoryFrame
      header={
        <>
          <ol aria-label="Steps" className="flex min-w-0 flex-1 items-center gap-4 text-sm">
            {STEPS.map((label, index) => (
              <li
                key={label}
                aria-current={index === props.step ? "step" : undefined}
                className={cn(
                  "items-center gap-1.5 truncate",
                  index === props.step
                    ? "flex font-medium"
                    : "hidden text-muted-foreground sm:flex",
                )}
              >
                {index < props.step ? (
                  <CheckIcon aria-label="Done" className="size-3.5 text-success-foreground" />
                ) : null}
                {label}
              </li>
            ))}
          </ol>
          {props.leave ? (
            <Button size="sm" variant="ghost-muted" className="shrink-0" onClick={props.leave}>
              Save and leave
            </Button>
          ) : null}
        </>
      }
    >
      <div className="scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-auto px-5 pt-10 pb-12 text-sm">
        <div className="mx-auto flex max-w-4xl flex-col gap-6">{props.children}</div>
      </div>
    </FactoryFrame>
  );
}

function Title(props: { readonly title: string; readonly line?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-2xl font-semibold text-balance">{props.title}</h1>
      {props.line ? <p className="text-muted-foreground">{props.line}</p> : null}
    </div>
  );
}

function Problem({ text }: { readonly text: string | null }) {
  return text ? (
    <p role="alert" className="text-destructive-foreground">
      {text}
    </p>
  ) : null;
}

/** Sends a message to the lead. Gives the problem, or null when it went. */
function useTellLead() {
  const send = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  return async (chat: ScopedThreadRef, text: string): Promise<string | null> =>
    failureMessage(
      await send({
        environmentId: chat.environmentId,
        input: {
          threadId: chat.threadId,
          message: { messageId: newMessageId(), role: "user", text, attachments: [] },
          runtimeMode: DEFAULT_RUNTIME_MODE,
          interactionMode: "default",
          createdAt: new Date().toISOString(),
        },
      }),
      "That didn't reach your lead. Try again.",
    );
}

function NewIdea() {
  const router = useRouter();
  const { environments } = useEnvironments();
  const providers = useEnvironmentProviders();
  const projects = useProjects();
  const createNew = useAtomCommand(projectEnvironment.createNew, { reportFailure: false });
  const tell = useTellLead();
  const [ideas, setIdeas] = useIdeas();
  const [idea, setIdea] = useState("");
  const [name, setName] = useState("");
  const [holdMyHand, setHoldMyHand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An older computer cannot make a project from a name alone.
  const computer = environments.find(
    ({ connection, serverConfig }) =>
      connection.phase === "connected" && serverConfig?.newProjectsRoot !== undefined,
  );
  const environmentId: EnvironmentId | undefined = computer?.environmentId;
  const model =
    environmentId === undefined
      ? null
      : resolveDefaultProviderModelSelection(providers.get(environmentId) ?? [], null);
  const unfinished = projects.filter((project) => ideas[projectKey(project)]?.started === 0);
  const ready = idea.trim() !== "" && name.trim() !== "" && !busy && model !== null;

  const begin = async () => {
    if (environmentId === undefined || model === null) return;
    setBusy(true);
    setError(null);
    try {
      const made = await createNew({ environmentId, input: { name: name.trim() } });
      if (made._tag === "Failure") throw squashAtomCommandFailure(made);
      const ref = { environmentId, projectId: made.value.projectId };
      const project = { environmentId, id: made.value.projectId, title: name.trim() };
      await waitForProject(ref);
      selectAddedProjectInSidebar(ref);
      if (made.value.commitError !== undefined)
        throw new Error(
          `Your project is there, but its first version didn't save: ${made.value.commitError}`,
        );
      await readTasksWebClient(environmentId).agents.factorySave({
        projectId: project.id,
        setup: suggestedSetup(model),
      });
      const chat = await createLead(project, model);
      setIdeas((saved) => ({ ...saved, [projectKey(project)]: { plan: null, started: 0 } }));
      const problem = await tell(chat, ideaMessage(name.trim(), idea.trim(), holdMyHand));
      if (problem) throw new Error(`${problem} It's in the sidebar under ${name.trim()}.`);
      openIdea(router, project);
    } catch (cause) {
      setError(plainErrorSentence(cause));
      setBusy(false);
    }
  };

  return (
    <Steps step={0} leave={null}>
      <form
        className="mx-auto flex w-full max-w-2xl flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) void begin();
        }}
      >
        <Title
          title="What do you want to make?"
          line="Say it the way you would tell a friend. You don't need the right words."
        />
        <Textarea
          aria-label="Your idea"
          placeholder="I want…"
          rows={5}
          value={idea}
          disabled={busy}
          onChange={(event) => setIdea(event.target.value)}
        />
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Give it a short name</span>
          <Input
            placeholder="Like: Garage sale"
            maxLength={60}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-medium">How much help do you want?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Choice
              title="Work on your own"
              line="Stops only for choices that matter."
              picked={!holdMyHand}
              disabled={busy}
              onPick={() => setHoldMyHand(false)}
            />
            <Choice
              title="Hold my hand"
              line="Explains each step first, and checks with you often."
              picked={holdMyHand}
              disabled={busy}
              onPick={() => setHoldMyHand(true)}
            />
          </div>
        </fieldset>
        <p className="text-muted-foreground">
          A second worker checks each job before you see it, and a third one tries out all but the
          small ones. You can change that under Set up in the Factory.
        </p>
        <Problem text={error} />
        {environmentId === undefined || model === null ? (
          <p role="status" className="text-muted-foreground">
            {environmentId === undefined
              ? "Connecting to your computer…"
              : "No AI is ready on this computer. Connect one in Settings, Providers."}
          </p>
        ) : null}
        <Button type="submit" className="self-start" disabled={!ready}>
          {busy ? "Getting your lead ready…" : "Next"}
        </Button>
        {unfinished.length > 0 ? (
          <section aria-label="Ideas you started">
            <h2 className="pb-1 text-muted-foreground">Ideas you started</h2>
            <ul className="-mx-2">
              {unfinished.map((project) => (
                <li key={projectKey(project)}>
                  <button
                    type="button"
                    onClick={() => openIdea(router, project)}
                    className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-start outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <TitleEmoji title={project.title} className="size-5" />
                    {project.title}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </form>
    </Steps>
  );
}

function Choice(props: {
  readonly title: string;
  readonly line: string;
  readonly picked: boolean;
  readonly disabled: boolean;
  readonly onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.picked}
      disabled={props.disabled}
      onClick={props.onPick}
      className={cn(
        "flex cursor-pointer flex-col gap-0.5 rounded-xl border bg-card p-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.picked ? "border-primary" : "border-border",
      )}
    >
      <span className="font-medium">{props.title}</span>
      <span className="text-muted-foreground">{props.line}</span>
    </button>
  );
}

function Interview({ project }: { readonly project: EnvironmentProject }) {
  const { environmentId } = project;
  const router = useRouter();
  const [ideas] = useIdeas();
  const list = useBotSectionLists([environmentId])[0];
  const lead = list?.bots.find((bot) => bot.projectId === project.id && isLead(bot));
  const leave = () => openProjectPage(router, project);
  if (!lead)
    return (
      <Steps step={0} leave={leave}>
        <p role="status" className="text-muted-foreground">
          {list?.loaded ? "This project has no lead, so there is nobody to ask." : "Opening…"}
        </p>
      </Steps>
    );
  return (
    <Talk
      project={project}
      chat={scopeThreadRef(environmentId, lead.threadId)}
      saved={ideas[projectKey(project)]}
      leave={leave}
    />
  );
}

function Talk(props: {
  readonly project: EnvironmentProject;
  readonly chat: ScopedThreadRef;
  readonly saved: SavedIdea | undefined;
  readonly leave: () => void;
}) {
  const { project, chat, saved, leave } = props;
  const router = useRouter();
  const [, setIdeas] = useIdeas();
  const shell = useThreadShell(chat);
  const thread = useThreadProjection(chat);
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(chat));
  const tell = useTellLead();
  // A message takes a moment to start the lead, so its old step does not come back in between.
  const [sentAfter, setSentAfter] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = thread?.projection.visibleTurnItems.length ?? 0;
  const talk = thread ? readTalk(thread.projection) : null;
  const openChat = () =>
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(chat),
    } as never);

  const say = async (text: string) => {
    setError(null);
    setSentAfter(items);
    const problem = await tell(chat, text);
    if (problem) {
      setError(problem);
      setSentAfter(null);
    }
    return problem === null;
  };

  const start = async (stages: ReadonlyArray<Stage>, number: number) => {
    if (!(await say(startStage(number, stages[number - 1]!.title)))) return;
    setIdeas((all) => ({ ...all, [projectKey(project)]: { plan: stages, started: number } }));
    openFactory(router, project);
  };

  const plan =
    saved && saved.started > 0 && saved.plan
      ? saved.plan
      : talk?.step?.kind === "plan"
        ? talk.step.stages
        : null;
  const question = pending?.userInputs[0];
  const sending = sentAfter !== null && sentAfter === items;
  const working = sending || (shell !== null && isThreadWorking(shell));

  if (plan !== null && (saved?.started || !working))
    return (
      <Steps step={3} leave={leave}>
        <Plan
          stages={plan}
          started={saved?.started ?? 0}
          busy={sending}
          error={error}
          onStart={(number) => void start(plan, number)}
          onChange={(text) => void say(`Change the plan: ${text}`)}
        />
      </Steps>
    );
  if (talk === null || pending === null)
    return (
      <Steps step={1} leave={leave}>
        <p role="status" className="text-muted-foreground">
          Opening…
        </p>
      </Steps>
    );
  if (question) {
    const only = question.questions.length === 1 ? question.questions[0]! : null;
    const { ask, why } = splitWhy(only?.question ?? "A few things only you know");
    return (
      <Steps step={1} leave={leave}>
        <Beside heard={talk.heard}>
          <p className="text-muted-foreground">Question {talk.heard.length + 1}</p>
          <Title title={ask} line={why ? `Why I'm asking: ${why}` : null} />
          <QuestionAnswers
            key={question.requestId}
            environmentId={chat.environmentId}
            threadId={chat.threadId}
            request={question}
            shortcut={YOU_DECIDE}
            onError={setError}
            onSettled={() => setError(null)}
          />
          <Problem text={error} />
        </Beside>
      </Steps>
    );
  }
  if (pending.approvals.length > 0)
    return (
      <Steps step={1} leave={leave}>
        <Title title="Your lead needs your OK first." line="It shows what it wants to do." />
        <Button className="self-start" onClick={openChat}>
          Open chat
        </Button>
      </Steps>
    );
  if (working)
    return (
      <Steps step={talk.heard.length === 0 ? 1 : 2} leave={leave}>
        <Beside heard={talk.heard}>
          <div role="status" className="flex items-center gap-2 text-base">
            <Busy />
            {talk.heard.length === 0 ? "Reading your idea…" : "Thinking about what you said…"}
          </div>
          <p className="text-muted-foreground">
            This can take a minute. You can leave, and your questions wait on Home.
          </p>
        </Beside>
      </Steps>
    );
  if (talk.step?.kind === "check")
    return (
      <Steps step={2} leave={leave}>
        <Check
          check={talk.step}
          error={error}
          onYes={() => void say(YES_MAKE_THE_PLAN)}
          onChange={(text) => void say(`Change this: ${text}`)}
        />
      </Steps>
    );
  return (
    <Steps step={1} leave={leave}>
      <Beside heard={talk.heard}>
        <Title title={talk.step ? "Your lead says" : "Your lead stopped early."} />
        {talk.step?.kind === "said" ? (
          <div className="rounded-xl border border-border bg-card p-3">
            <AssistantMessageMarkdown text={talk.step.text} cwd={undefined} className="text-sm" />
          </div>
        ) : null}
        <OwnAnswer
          key={items}
          label="Reply"
          placeholder="Type your reply"
          disabled={false}
          startOpen
          onSend={(text) => void say(text)}
        />
        <div className="-ms-2.5 flex flex-wrap">
          <Button size="sm" variant="ghost-muted" onClick={() => void say("Carry on.")}>
            Carry on
          </Button>
          <Button size="sm" variant="ghost-muted" onClick={openChat}>
            Open chat
          </Button>
        </div>
        <Problem text={error} />
      </Beside>
    </Steps>
  );
}

/** The step on the left, and what the person said so far on the right. */
function Beside(props: { readonly heard: IdeaTalk["heard"]; readonly children: ReactNode }) {
  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-4">{props.children}</div>
      {props.heard.length > 0 ? (
        <section aria-label="What you said so far">
          <h2 className="text-muted-foreground">What you said so far</h2>
          <dl className="divide-y divide-border">
            {props.heard.map(({ id, ask, said }) => (
              <div key={id} className="py-2.5">
                <dt className="text-muted-foreground">{ask}</dt>
                <dd className="font-medium wrap-anywhere">{said}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}

const ANSWERS = {
  yes: { title: "Yes, this can be built.", tone: "bg-success" },
  partly: { title: "Part of this can be built.", tone: "bg-warning" },
  no: { title: "Not like this.", tone: "bg-destructive" },
} as const;

function Check(props: {
  readonly check: IdeaCheck;
  readonly error: string | null;
  readonly onYes: () => void;
  readonly onChange: (text: string) => void;
}) {
  const { summary, answer, hardest, lists } = props.check;
  return (
    <>
      <Title title="Did I get this right?" line={summary} />
      {answer ? (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
          <span
            aria-hidden
            className={cn("mt-1.5 size-2 shrink-0 rounded-full", ANSWERS[answer].tone)}
          />
          <div>
            <p className="font-medium">{ANSWERS[answer].title}</p>
            <p className="text-muted-foreground">{hardest}</p>
          </div>
        </div>
      ) : null}
      {lists.exists.length > 0 ? (
        <Note title="Something like this already exists" points={lists.exists} />
      ) : null}
      <div className="grid gap-6 sm:grid-cols-3">
        <Points title="It must have" points={lists.must} Icon={CheckIcon} />
        <Points title="Later" points={lists.later} Icon={ClockIcon} />
        <Points title="Not doing" points={lists.not} Icon={XIcon} />
      </div>
      {lists.picked.length > 0 ? (
        <Note title="What I picked for you" points={lists.picked} />
      ) : null}
      {lists.unsaid.length > 0 ? <Note title="You didn't mention" points={lists.unsaid} /> : null}
      <Problem text={props.error} />
      <div className="flex flex-col gap-3">
        <Button className="self-start" onClick={props.onYes}>
          Yes, make the plan
        </Button>
        <OwnAnswer
          label="Change something"
          placeholder="What should be different?"
          disabled={false}
          onSend={props.onChange}
        />
      </div>
    </>
  );
}

function Points(props: {
  readonly title: string;
  readonly points: ReadonlyArray<string>;
  readonly Icon: LucideIcon;
}) {
  const { title, points, Icon } = props;
  if (points.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="font-medium">{title}</h2>
      <ul className="flex flex-col gap-1.5 pt-2">
        {points.map((point) => (
          <li key={point} className="flex items-start gap-2">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 wrap-anywhere">{point}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Note(props: { readonly title: string; readonly points: ReadonlyArray<string> }) {
  return (
    <section aria-label={props.title} className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-medium">{props.title}</h2>
      {props.points.map((point) => (
        <AssistantMessageMarkdown
          key={point}
          text={point}
          cwd={undefined}
          className="pt-1 text-sm"
        />
      ))}
    </section>
  );
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six"];

function Plan(props: {
  readonly stages: ReadonlyArray<Stage>;
  readonly started: number;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onStart: (stage: number) => void;
  readonly onChange: (text: string) => void;
}) {
  const { stages, started } = props;
  const next = started + 1;
  const count = NUMBERS[stages.length] ?? String(stages.length);
  return (
    <>
      <Title
        title={
          stages.length === 1
            ? "One stage. You try it when it's done."
            : `${count} stages. You try each one before the next.`
        }
        line={
          started === 0
            ? "Nothing is built until you press Start."
            : next <= stages.length
              ? `Add stage ${started} to your app and try it before you start the next one.`
              : "Every stage is started."
        }
      />
      <ol className="divide-y divide-border border-y border-border">
        {stages.map((stage, index) => (
          <li
            key={stage.title}
            className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[1.5rem_minmax(0,3fr)_minmax(0,2fr)]"
          >
            <span className="text-base font-semibold text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <div>
              <p className="flex flex-wrap items-center gap-x-2 font-medium">
                {stage.title}
                {index < started ? (
                  <span className="font-normal text-success-foreground">Started</span>
                ) : null}
              </p>
              <p className="text-muted-foreground">{stage.what}</p>
            </div>
            {stage.tryIt ? (
              <div>
                <p className="text-muted-foreground">When it's done, you can</p>
                <p>{stage.tryIt}</p>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      <Problem text={props.error} />
      <div className="flex flex-col gap-3">
        {next <= stages.length ? (
          <Button className="self-start" disabled={props.busy} onClick={() => props.onStart(next)}>
            Start stage {next}
          </Button>
        ) : null}
        {started === 0 ? (
          <OwnAnswer
            label="Change the plan"
            placeholder="What should be different?"
            disabled={props.busy}
            onSend={props.onChange}
          />
        ) : null}
      </div>
    </>
  );
}
