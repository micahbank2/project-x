import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  buildPendingUserInputAnswers,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type ThreadId,
} from "@t3tools/contracts";
import { proposedPlanTitle } from "@t3tools/shared/proposedPlanText";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { TriangleAlertIcon } from "lucide-react";
import { factoryRoleOf, type JobCopyState } from "@t3tools/tasks-contracts/v1";
import { useEffect, useState, type ReactNode } from "react";

import { ApprovalText } from "../components/chat/ApprovalText";
import { AssistantMessageMarkdown } from "../components/chat/AssistantMessageMarkdown";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { cn, newMessageId } from "../lib/utils";
import { useEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { explainApproval, hardToUndo } from "./explainRequest";
import type { AddedChange } from "./changes";
import { whoLooked } from "./factory";
import { HardToUndoAnswers, HardToUndoWarning } from "./HardToUndo";
import { splitWhy } from "./idea";
import { isChecking, readOption, readOutput, whyHere, type Decision } from "./inbox";
import { ChangedFiles, Clash, settleClash } from "./JobCopyParts";
import { BUILD_IT, changePlan, readPlan, SAY_IT_PLAIN } from "./plan";
import { readReceipt } from "./receipt";
import { ReceiptList } from "./ReceiptList";
import { RunIt } from "./RunIt";
import { SeeIt } from "./SeeIt";
import { StoryView } from "./StoryView";
import { TitleEmoji } from "./TitleEmoji";
import { formatAgo } from "./time";

export interface DecisionActions {
  /** Settled: say so and move on to the next row. */
  readonly onSettled: (message: string, added?: AddedChange | null) => void;
  readonly onTomorrow: () => void;
  readonly onRemove: (reason: string) => void;
  readonly openChat: (threadId: ThreadId) => void;
}

const REMOVE_REASONS = [
  "I already took care of it",
  "It's out of date",
  "It doesn't matter",
  "It got something wrong",
];

export function failureMessage(result: unknown, fallback: string): string | null {
  const value = result as { _tag?: string };
  if (value?._tag !== "Failure") return null;
  if (isAtomCommandInterrupted(value as never)) return fallback;
  const failure = squashAtomCommandFailure(value as never) as unknown;
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

const thrownMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/** The question on the right: what it is, the answers, and what else can be done with it. */
export function DecisionDetail(props: DecisionActions & { readonly decision: Decision }) {
  const { decision } = props;
  return decision.source === "chat" ? (
    <ChatDecision {...props} decision={decision} />
  ) : (
    <TaskDecision {...props} decision={decision} />
  );
}

function Frame(
  props: DecisionActions & {
    readonly decision: Decision;
    readonly heading: string;
    readonly children: ReactNode;
    readonly onOpenChat: (() => void) | null;
    readonly ifYouWait: string;
    readonly error: string | null;
  },
) {
  const { decision } = props;
  const [removing, setRemoving] = useState(false);
  return (
    <article className="flex flex-col gap-4 text-sm" aria-label={decision.title}>
      <div className="flex min-w-0 items-center gap-2">
        <TitleEmoji title={decision.projectTitle ?? decision.title} className="size-6" />
        <span className="min-w-0 truncate font-medium">
          {decision.projectTitle ?? "No project"}
        </span>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {decision.source === "chat" ? "Asked in a chat" : "From a worker"}
          {decision.since > 0 ? `, ${formatAgo(new Date(decision.since).toISOString())}` : null}
        </span>
      </div>
      <h2 className="text-xl font-semibold text-balance break-words">{props.heading}</h2>
      {props.children}
      {props.error ? (
        <p role="alert" className="text-destructive-foreground">
          {props.error}
        </p>
      ) : null}
      <div className="-ms-2.5 flex flex-wrap gap-1">
        <Button size="sm" variant="ghost-muted" onClick={props.onTomorrow}>
          Ask me tomorrow
        </Button>
        <Button
          size="sm"
          variant="ghost-muted"
          aria-expanded={removing}
          onClick={() => setRemoving((open) => !open)}
        >
          Remove
        </Button>
        {props.onOpenChat ? (
          <Button size="sm" variant="ghost-muted" onClick={props.onOpenChat}>
            Open chat
          </Button>
        ) : null}
      </div>
      {removing ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3">
          <p className="font-medium">Why remove it?</p>
          <div className="flex flex-wrap gap-2">
            {REMOVE_REASONS.map((reason) => (
              <Button
                key={reason}
                size="sm"
                variant="outline"
                onClick={() => props.onRemove(reason)}
              >
                {reason}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            This only clears it from Home on this device. The agent is not told.
          </p>
        </div>
      ) : null}
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t border-border pt-4">
        <dt className="text-muted-foreground">If you wait</dt>
        <dd>{props.ifYouWait}</dd>
        <dt className="text-muted-foreground">Why it's here</dt>
        <dd>{whyHere(decision).long}</dd>
      </dl>
    </article>
  );
}

function AnswerButton(props: {
  readonly label: string;
  readonly note?: string | undefined;
  readonly primary: boolean;
  readonly disabled: boolean;
  readonly pressed?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button
      size="multiline"
      variant={props.primary ? "default" : "outline"}
      className="w-full justify-between text-start"
      disabled={props.disabled}
      aria-pressed={props.pressed}
      onClick={props.onClick}
    >
      <span className="min-w-0">{props.label}</span>
      {props.note ? <span className="shrink-0 font-normal opacity-85">{props.note}</span> : null}
    </Button>
  );
}

/** A typed answer: a button that opens one line to write in. */
export function OwnAnswer(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly startOpen?: boolean;
  readonly onSend: (text: string) => void;
}) {
  const [open, setOpen] = useState(props.startOpen === true);
  const [text, setText] = useState("");
  if (!open)
    return (
      <Button
        size="sm"
        variant="ghost-muted"
        className="-ms-2.5 self-start"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        {props.label}
      </Button>
    );
  const ready = text.trim().length > 0 && !props.disabled;
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) props.onSend(text.trim());
      }}
    >
      <Input
        aria-label={props.placeholder}
        placeholder={props.placeholder}
        value={text}
        disabled={props.disabled}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" disabled={!ready}>
        Send
      </Button>
    </form>
  );
}

/* A chat's question or permission request */

function ChatDecision(
  props: DecisionActions & { readonly decision: Extract<Decision, { source: "chat" }> },
) {
  const { thread } = props.decision;
  const pending = useAtomValue(
    environmentThreadDetails.pendingRequestsAtom(scopeThreadRef(thread.environmentId, thread.id)),
  );
  const approval = pending?.approvals[0];
  const question = pending?.userInputs[0];
  if (props.decision.kind === "plan") return <PlanDecision {...props} />;
  if (approval) return <ApprovalDecision key={approval.requestId} {...props} approval={approval} />;
  if (question) return <QuestionDecision key={question.requestId} {...props} question={question} />;
  return (
    <Frame
      {...props}
      heading={props.decision.title}
      error={null}
      onOpenChat={null}
      ifYouWait="Your other chats keep going. This one stays where it is."
    >
      <p className="text-muted-foreground" role={pending === null ? "status" : undefined}>
        {pending === null
          ? "Loading the question…"
          : "Only you can do this one, such as a sign-in or a password. The chat shows what it needs."}
      </p>
      <Button className="self-start" onClick={() => props.openChat(thread.id)}>
        Open chat
      </Button>
    </Frame>
  );
}

/** A chat's plan. It opens with the part for people, and the technical part is one press away. */
function PlanDecision(
  props: DecisionActions & { readonly decision: Extract<Decision, { source: "chat" }> },
) {
  const { thread } = props.decision;
  const { environmentId, id: threadId } = thread;
  const rows = useAtomValue(
    environmentThreadDetails.visibleTurnItemsAtom(scopeThreadRef(environmentId, threadId)),
  );
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const send = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const setMode = useOrchestrationCommand(threadEnvironment.setInteractionMode, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const last = rows.findLast(
    ({ item }) =>
      item.type === "proposed_plan" || (item.type === "assistant_message" && item.text !== ""),
  );
  // An agent often says a last sentence after its plan. One without a plan answered in words only.
  const turn = rows.filter(({ item }) => item.runId === last?.item.runId);
  const plan = turn.findLast(({ item }) => item.type === "proposed_plan")?.item;
  const markdown =
    plan?.type === "proposed_plan"
      ? plan.markdown
      : last?.item.type === "assistant_message"
        ? last.item.text
        : null;
  const read = markdown === null ? null : readPlan(markdown);
  const disabled = busy || !canOperate || read === null;

  const tell = async (text: string, build: boolean, said: string) => {
    setBusy(true);
    setError(null);
    // A message alone leaves the chat in the mode where it may only plan.
    const locked = build
      ? failureMessage(
          await setMode({ environmentId, input: { threadId, interactionMode: "default" } }),
          "The agent can't start building. Try again.",
        )
      : null;
    if (locked) {
      setError(locked);
      setBusy(false);
      return;
    }
    const failed = failureMessage(
      await send({
        environmentId,
        input: {
          threadId,
          message: { messageId: newMessageId(), role: "user", text, attachments: [] },
          runtimeMode: thread.runtimeMode,
          interactionMode: build ? "default" : "plan",
          ...(build && plan?.type === "proposed_plan"
            ? { sourceProposedPlan: { threadId, planId: plan.planId } }
            : {}),
          createdAt: new Date().toISOString(),
        },
      }),
      "That didn't reach the agent. Try again.",
    );
    if (failed) {
      // Nobody builds, so the plan has to stay on Home.
      if (build) await setMode({ environmentId, input: { threadId, interactionMode: "plan" } });
      setError(failed);
      setBusy(false);
    } else props.onSettled(said);
  };

  return (
    <Frame
      {...props}
      heading={(markdown === null ? null : proposedPlanTitle(markdown)) ?? props.decision.title}
      error={error}
      onOpenChat={() => props.openChat(threadId)}
      ifYouWait="Nothing changes. The plan waits for you, and your other work keeps going."
    >
      {read === null || markdown === null ? (
        <p className="text-muted-foreground" role="status">
          Loading the plan…
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {read.plain && !all ? <h3 className="text-muted-foreground">In plain words</h3> : null}
          <div
            className={cn(
              "rounded-xl border border-border bg-card p-3",
              // What the person has to decide often comes last, so that part never hides in a scroll.
              (all || read.plain === null) && "max-h-[32rem] overflow-auto",
            )}
          >
            <AssistantMessageMarkdown
              text={all ? markdown : read.start}
              cwd={undefined}
              className="text-sm"
            />
          </div>
          <Button
            size="sm"
            variant="ghost-muted"
            className="-ms-2.5 self-start"
            onClick={() => setAll(!all)}
          >
            {all ? "Show less" : "Show the whole plan"}
          </Button>
        </div>
      )}
      <AnswerButton
        label="Looks good, build it"
        primary
        disabled={disabled}
        onClick={() => void tell(BUILD_IT, true, "It's building your plan now.")}
      />
      <p className="text-xs text-muted-foreground">
        A worker of this project builds it in a separate copy. Without a worker, it builds right in
        your project.
      </p>
      {read !== null && read.plain === null ? (
        <AnswerButton
          label="Say it in plain words first"
          primary={false}
          disabled={disabled}
          onClick={() => void tell(SAY_IT_PLAIN, false, "It's writing the plan in plain words.")}
        />
      ) : null}
      <OwnAnswer
        label="Change the plan"
        placeholder="What should be different?"
        disabled={disabled}
        onSend={(text) => void tell(changePlan(text), false, "It's changing the plan.")}
      />
    </Frame>
  );
}

const DECISION_LABELS: ReadonlyArray<{
  readonly decision: ProviderApprovalDecision;
  readonly label: string;
  readonly settled: string;
}> = [
  { decision: "accept", label: "Yes, go ahead", settled: "You said yes. It's carrying on." },
  { decision: "decline", label: "No, don't do this", settled: "You said no. It won't do this." },
  {
    decision: "acceptForSession",
    label: "Yes, and stop asking in this chat",
    settled: "You said yes for this whole chat.",
  },
];

function ApprovalDecision(
  props: DecisionActions & {
    readonly decision: Extract<Decision, { source: "chat" }>;
    readonly approval: ThreadPendingApproval;
  },
) {
  const { approval } = props;
  const { thread } = props.decision;
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const live = approval.responseCapability === "live";
  const explained = explainApproval(approval);
  const loss = hardToUndo(approval);
  const already = explained.steps.filter((step) =>
    /^(?:Delete|Remove|Throw away|Replace) /u.test(step),
  );
  // The red box names one loss. With more than one, every step stays in view.
  const steps =
    loss === null
      ? explained.steps
      : explained.understood
        ? already.length === 1
          ? explained.steps.filter((step) => !already.includes(step))
          : explained.steps
        : [];
  const showRaw = explained.showRaw || loss !== null;
  const showDetails = showRaw || detailsOpen;
  const buttons = DECISION_LABELS.filter(
    ({ decision }) =>
      (approval.options === undefined ||
        approval.options.some((option) => option.decision === decision)) &&
      // One press never allows more than this step when the step is risky or not understood.
      (decision !== "acceptForSession" || !showRaw),
  );
  const risks = [
    ...explained.risks,
    ...(approval.options ?? []).flatMap((option) =>
      option.warning && option.decision === "accept" ? [option.warning] : [],
    ),
  ];

  const decide = async (choice: (typeof DECISION_LABELS)[number]) => {
    setBusy(true);
    setError(null);
    const failed = failureMessage(
      await respond({
        environmentId: thread.environmentId,
        input: { threadId: thread.id, requestId: approval.requestId, decision: choice.decision },
      }),
      "Your answer didn't go through. Try again.",
    );
    setBusy(false);
    if (failed) setError(failed);
    else props.onSettled(choice.settled);
  };

  const says = buttons.find(({ decision }) => decision === "accept");
  const declines = buttons.find(({ decision }) => decision === "decline");

  return (
    <Frame
      {...props}
      heading={loss === null ? "Can I do this?" : "Stop. This is hard to undo."}
      error={error}
      onOpenChat={() => props.openChat(thread.id)}
      ifYouWait="Nothing happens. This chat waits, and your other chats keep going."
    >
      {loss === null ? null : <HardToUndoWarning loss={loss} />}
      {steps.length === 0 ? null : steps.length === 1 ? (
        <p>{loss === null ? steps[0] : `It also does this: ${steps[0]}`}</p>
      ) : (
        <ol className="list-decimal space-y-1 ps-5">
          {steps.map((step, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- steps never reorder and two may read alike
            <li key={index}>{step}</li>
          ))}
        </ol>
      )}
      {loss === null && risks.length > 0 ? (
        <ul
          aria-label="Before you say yes"
          className="flex flex-col gap-1.5 rounded-xl border border-warning/30 bg-warning-surface px-3 py-2.5 text-warning-foreground"
        >
          {risks.map((risk) => (
            <li key={risk} className="flex gap-2">
              <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{risk}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {approval.reason && loss === null ? (
        <p className="text-muted-foreground">The agent says: {approval.reason}</p>
      ) : null}
      {approval.fileChange ? (
        <FileChangePreview change={approval.fileChange} />
      ) : approval.detail ? (
        <div className="flex flex-col gap-2">
          {showRaw ? null : (
            <Button
              size="sm"
              variant="ghost-muted"
              className="-ms-2.5 self-start"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((open) => !open)}
            >
              {detailsOpen ? "Hide the exact command" : "Show the exact command"}
            </Button>
          )}
          {showDetails ? (
            <div className="max-h-60 overflow-auto rounded-lg border border-border bg-code p-3 font-mono text-xs">
              <ApprovalText text={approval.detail} label="Exactly what the agent asked" />
            </div>
          ) : null}
        </div>
      ) : null}
      {live ? null : (
        <p className="text-muted-foreground">
          The agent stopped before you answered. Open the chat to start it again.
        </p>
      )}
      {loss !== null && says && declines ? (
        <HardToUndoAnswers
          disabled={busy || !live || !canOperate}
          onAnswer={(decision) => void decide(decision === "accept" ? says : declines)}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {buttons.map((choice) => (
            <AnswerButton
              key={choice.decision}
              label={choice.label}
              // Never the bright button on a risky step.
              primary={choice.decision === "accept" && !explained.showRaw && risks.length === 0}
              disabled={busy || !live || !canOperate}
              onClick={() => void decide(choice)}
            />
          ))}
        </div>
      )}
    </Frame>
  );
}

/** The words that go into a file and come out of it, before the person says yes. */
function FileChangePreview(props: {
  readonly change: NonNullable<ThreadPendingApproval["fileChange"]>;
}) {
  const { change } = props;
  const whole = change.operation !== "edit";
  return (
    <div className="flex flex-col gap-3">
      {change.parts.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- parts never reorder and two may read alike
        <div key={index} className="flex flex-col gap-3">
          {part.before ? <FileText label="Comes out" text={part.before} /> : null}
          {part.after ? (
            <FileText label={whole ? "What the file will say" : "Goes in"} text={part.after} />
          ) : change.cut ? null : (
            <p className="text-muted-foreground">
              {whole ? "The file will be empty." : "Nothing goes in its place."}
            </p>
          )}
          {part.everywhere ? (
            <p className="text-muted-foreground">Everywhere it appears in the file.</p>
          ) : null}
        </div>
      ))}
      {change.cut ? (
        <p className="text-warning-foreground">This is long, so only the start of it is here.</p>
      ) : null}
      <p className="text-xs text-muted-foreground wrap-anywhere">Where it is: {change.path}</p>
    </div>
  );
}

function FileText(props: { readonly label: string; readonly text: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">{props.label}</p>
      <div className="max-h-60 overflow-auto rounded-lg border border-border bg-code p-3 font-mono text-xs">
        <ApprovalText text={props.text} label={props.label} />
      </div>
    </div>
  );
}

function QuestionDecision(
  props: DecisionActions & {
    readonly decision: Extract<Decision, { source: "chat" }>;
    readonly question: ThreadPendingUserInput;
  },
) {
  const { question: request } = props;
  const { thread } = props.decision;
  const [error, setError] = useState<string | null>(null);
  const only = request.questions.length === 1 ? request.questions[0]! : null;
  const asked = only ? splitWhy(only.question) : null;
  return (
    <Frame
      {...props}
      heading={asked ? asked.ask : props.decision.title}
      error={error}
      onOpenChat={() => props.openChat(thread.id)}
      ifYouWait="This chat waits for you. Your other chats keep going."
    >
      {asked?.why ? <p className="text-muted-foreground">{asked.why}</p> : null}
      <QuestionAnswers
        environmentId={thread.environmentId}
        threadId={thread.id}
        request={request}
        onError={setError}
        onSettled={props.onSettled}
      />
    </Frame>
  );
}

/** The answers to a chat's question: tap one, pick several, or type your own. */
export function QuestionAnswers(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly request: ThreadPendingUserInput;
  readonly onError: (error: string | null) => void;
  readonly onSettled: (said: string) => void;
  /** A typed answer offered as a button, such as letting the agent choose. */
  readonly shortcut?: string;
}) {
  const { request, environmentId, threadId } = props;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const [drafts, setDrafts] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [busy, setBusy] = useState(false);
  const questions = request.questions;
  const only = questions.length === 1 ? questions[0]! : null;
  const oneTap = only !== null && !only.multiSelect;
  const live = request.responseCapability !== "not_resumable";
  const disabled = busy || !live || !canOperate;

  const send = async (answered: Record<string, PendingUserInputDraftAnswer>, said: string) => {
    const answers = buildPendingUserInputAnswers(questions, answered);
    if (answers === null || disabled) return;
    setBusy(true);
    props.onError(null);
    const failed = failureMessage(
      await respond({
        environmentId,
        input: { threadId, requestId: request.requestId, answers },
      }),
      "Your answer didn't go through. Try again.",
    );
    setBusy(false);
    if (failed) props.onError(failed);
    else props.onSettled(said);
  };

  const pick = (id: string, value: string, label: string, multi: boolean) => {
    const chosen = drafts[id]?.selectedOptionValues ?? [];
    const next = {
      ...drafts,
      [id]: {
        selectedOptionValues: !multi
          ? [value]
          : chosen.includes(value)
            ? chosen.filter((entry) => entry !== value)
            : [...chosen, value],
      },
    };
    setDrafts(next);
    if (oneTap) void send(next, `You said: ${label}`);
  };

  return (
    <>
      {questions.map((entry) => {
        const chosen = drafts[entry.id]?.selectedOptionValues ?? [];
        return (
          <fieldset key={entry.id} className="flex min-w-0 flex-col gap-2">
            {only ? (
              <legend className="sr-only">{splitWhy(entry.question).ask}</legend>
            ) : (
              <legend className="mb-2 font-medium">{splitWhy(entry.question).ask}</legend>
            )}
            {entry.options.map((option) => {
              const value = option.value ?? option.label;
              const { label, suggested } = readOption(option.label);
              const pressed = chosen.includes(value);
              return (
                <div key={value} className="flex flex-col gap-1">
                  <AnswerButton
                    label={label}
                    note={suggested ? "I'd pick this" : undefined}
                    primary={oneTap ? suggested : pressed}
                    {...(oneTap ? {} : { pressed })}
                    disabled={disabled}
                    onClick={() => pick(entry.id, value, label, entry.multiSelect)}
                  />
                  {option.description && option.description !== option.label ? (
                    <p className="px-3.5 text-xs text-muted-foreground">{option.description}</p>
                  ) : null}
                </div>
              );
            })}
          </fieldset>
        );
      })}
      {oneTap ? null : (
        <Button
          className="self-start"
          disabled={disabled || buildPendingUserInputAnswers(questions, drafts) === null}
          onClick={() => void send(drafts, "Your answers are in. It's carrying on.")}
        >
          Send answers
        </Button>
      )}
      {only && only.allowCustomAnswer !== false ? (
        <OwnAnswer
          label="Say it my way"
          placeholder="Type your own answer"
          disabled={disabled}
          startOpen={only.options.length === 0}
          onSend={(text) => void send({ [only.id]: { customAnswer: text } }, `You said: ${text}`)}
        />
      ) : null}
      {props.shortcut && only && only.allowCustomAnswer !== false ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="-ms-2.5 self-start"
          disabled={disabled}
          onClick={() =>
            void send({ [only.id]: { customAnswer: props.shortcut! } }, props.shortcut!)
          }
        >
          {props.shortcut}
        </Button>
      ) : null}
      {live ? null : (
        <p className="text-muted-foreground">
          The agent stopped before you answered. Open the chat to answer there.
        </p>
      )}
    </>
  );
}

const TRY_AGAIN =
  "Your last run stopped before the job was finished. Check what is already done, then finish it.";

const newestRun = <Run extends { readonly startedAt: string }>(runs: ReadonlyArray<Run>) =>
  runs.toSorted((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

const NEWS = "Another worker looked at this job after you. Read it again with task_get first.\n\n";

const NOTE_START = 280;

/** What the worker wrote. Beside a finished page a long note starts short. */
function WorkerNote(props: { readonly text: string; readonly short: boolean }) {
  const [all, setAll] = useState(false);
  const [first = ""] = props.text.split(/\n{2,}/);
  const cut = props.short && !all && props.text.length > NOTE_START;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="max-h-96 overflow-auto rounded-xl border border-border bg-card p-3">
        <AssistantMessageMarkdown
          text={cut ? first : props.text}
          cwd={undefined}
          className="text-sm"
        />
      </div>
      {cut && first !== props.text ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="-ms-2.5 self-start"
          onClick={() => setAll(true)}
        >
          Read the whole note
        </Button>
      ) : null}
    </div>
  );
}

/* A worker's task: a question, something in the way, or finished work */

function TaskDecision(
  props: DecisionActions & { readonly decision: Extract<Decision, { source: "task" }> },
) {
  const { decision } = props;
  const { environmentId, task } = decision;
  const checking = decision.kind === "check";
  const cutOff = decision.kind === "stopped" && task.status.trim().toLowerCase() !== "failed";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const access = readTasksWebAccess(environmentId);
  const disabled = busy || !access.canMutateTasks;
  const client = readTasksWebClient(environmentId);
  const { text: output, crash } = readOutput(task.output);

  const attempt = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(thrownMessage(cause, fallback));
    }
    setBusy(false);
  };

  const latestRun = async () => {
    const { runs } = await client.agents.searchRuns({ taskId: task.id, limit: 50 });
    return newestRun(runs);
  };

  const openChat = () =>
    void attempt(async () => {
      const run = await latestRun();
      if (!run) throw new Error("No worker has started on this yet, so there is no chat to open.");
      props.openChat(run.threadId);
    }, "The chat didn't open. Try again.");

  const reply = (text: string, said: string) =>
    void attempt(async () => {
      const { runs } = await client.agents.searchRuns({ taskId: task.id, limit: 50 });
      const last = newestRun(runs);
      // A checker or tester can go on with its own look. Only the builder changes the work.
      const run =
        decision.kind === "stopped" || decision.kind === "stuck"
          ? last
          : (newestRun(runs.filter(({ agentId }) => factoryRoleOf(agentId) === "builder")) ?? last);
      if (!run)
        throw new Error("No worker has started on this yet, so nobody would get your answer.");
      await client.agents.messageRun({
        runId: run.id,
        text: run === last ? text : NEWS + text,
      });
      // The worker has it now. If only this last step fails, the row stays and says so.
      if (!isChecking(task)) await client.tasks.update({ id: task.id, status: "In Progress" });
      props.onSettled(said);
    }, "Your answer didn't go through. Try again.");

  const [copy, setCopy] = useState<JobCopyState | null>(null);
  const [pageThread, setPageThread] = useState<ThreadId | null>(null);
  const [looked, setLooked] = useState<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the computer what the finished job changed
  useEffect(() => {
    if (!checking) return;
    let current = true;
    const { agents } = readTasksWebClient(environmentId);
    agents.copyLook({ taskId: task.id }).then(
      (state) => {
        if (!current) return;
        setCopy(state);
      },
      (cause: unknown) =>
        current && setError(thrownMessage(cause, "Couldn't read what this job changed.")),
    );
    // The page is read as one of the worker's chat files. Without it the card still works.
    agents.searchRuns({ taskId: task.id, limit: 50 }).then(
      ({ runs }) => {
        if (!current) return;
        setPageThread(newestRun(runs)?.threadId ?? null);
        setLooked(whoLooked(runs));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [checking, environmentId, task.id]);

  const finish = () =>
    void attempt(async () => {
      if (task.projectId)
        await client.agents
          .appStop({ projectId: task.projectId, taskId: task.id })
          .catch(() => undefined);
      const added =
        copy?.type === "ready" ? await client.agents.copyAdd({ taskId: task.id }) : null;
      if (added?.type === "clash") {
        setCopy(added);
        return;
      }
      if (added) setCopy({ type: "none", files: [], clashes: [], newer: null, page: null });
      await client.tasks.update({ id: task.id, status: "Done" });
      props.onSettled(
        added === null
          ? "Marked as done."
          : added.added && !added.committed
            ? "It's in your app now, next to your other unsaved changes."
            : "It's in your app now.",
        added?.change && task.projectId
          ? { environmentId, projectId: task.projectId, id: added.change }
          : null,
      );
    }, "That didn't save. Try again.");

  const receipt = checking ? readReceipt(output) : null;
  const words = receipt?.note ?? output;
  const note = words ? (
    <WorkerNote text={words} short={checking} />
  ) : output || (crash && decision.kind === "stopped") ? null : (
    <p className="text-muted-foreground">
      The worker left no note. Open the chat to see what happened.
    </p>
  );

  return (
    <Frame
      {...props}
      heading={task.title}
      error={error}
      onOpenChat={openChat}
      ifYouWait={
        checking
          ? copy !== null && copy.type !== "none"
            ? "Your app stays as it is. The work waits in its own copy."
            : "Nothing changes. The finished work waits for you."
          : decision.jobsWaiting > 0
            ? `${decision.jobsWaiting === 1 ? "1 job stays" : `${decision.jobsWaiting} jobs stay`} in line behind it.`
            : "This job stays where it is. Your other work keeps going."
      }
    >
      {cutOff ? (
        <p>
          Nobody is working on this any more. The worker was cut off, which happens when the app
          closes. What it did so far is kept.
        </p>
      ) : null}
      {checking ? null : note}
      {crash && decision.kind === "stopped" && !cutOff ? (
        <p className="text-muted-foreground">What went wrong: {crash}</p>
      ) : null}
      {decision.kind === "stopped" || decision.kind === "stuck" ? (
        <StoryView environmentId={environmentId} taskId={task.id} />
      ) : null}
      {checking ? (
        <>
          {copy?.type === "ready" && copy.page && pageThread ? (
            <SeeIt
              environmentId={environmentId}
              threadId={pageThread}
              page={copy.page}
              title={task.title}
            />
          ) : copy !== null && copy.type !== "none" && copy.page === null && task.projectId ? (
            <RunIt
              environmentId={environmentId}
              projectId={task.projectId}
              taskId={task.id}
              title={task.title}
              canStart={access.canMutateAgents}
              onFix={(message) => reply(message, "The worker is finding out why.")}
            />
          ) : null}
          {note}
          {receipt ? <ReceiptList parts={receipt.parts} /> : null}
          {looked ? <p className="text-muted-foreground">{looked}</p> : null}
          <StoryView environmentId={environmentId} taskId={task.id} />
          {copy?.type === "ready" ? <ChangedFiles files={copy.files} /> : null}
          {copy?.type === "clash" ? (
            <>
              <Clash files={copy.clashes} />
              <AnswerButton
                label="Ask the worker to sort it out"
                primary
                disabled={disabled || !access.canMutateAgents}
                onClick={() => reply(settleClash(copy), "The worker is sorting it out.")}
              />
            </>
          ) : (
            <AnswerButton
              label={
                copy?.type === "ready" ? "Looks good, add it to my app" : "Looks good, mark it done"
              }
              primary
              disabled={disabled || copy === null}
              onClick={finish}
            />
          )}
          <OwnAnswer
            label="Ask for a change"
            placeholder="What should be different?"
            disabled={disabled || !access.canMutateAgents}
            onSend={(text) => reply(text, "Sent back with your change.")}
          />
        </>
      ) : (
        <>
          {decision.kind === "stopped" ? (
            <AnswerButton
              label="Try again"
              primary
              disabled={disabled || !access.canMutateAgents}
              onClick={() => reply(TRY_AGAIN, "It's trying again.")}
            />
          ) : null}
          <OwnAnswer
            label={decision.kind === "stopped" ? "Tell it something first" : "Answer"}
            placeholder={decision.kind === "stopped" ? "What should it know?" : "Type your answer"}
            disabled={disabled || !access.canMutateAgents}
            startOpen={decision.kind !== "stopped"}
            onSend={(text) => reply(text, `You said: ${text}`)}
          />
        </>
      )}
    </Frame>
  );
}
