import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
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
import { AuthOrchestrationOperateScope, type ProviderApprovalDecision } from "@t3tools/contracts";
import {
  CheckIcon,
  ChevronRightIcon,
  CornerUpLeftIcon,
  FileEditIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
  TerminalIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useState } from "react";

import { ApprovalText } from "../components/chat/ApprovalText";
import { ProjectFavicon } from "../components/ProjectFavicon";
import { useEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { explainApproval } from "./explainRequest";
import { displayTitle, waitsWithoutCard } from "./model";
import { formatAgo } from "./time";

export interface NeedsYouCardProps {
  readonly thread: EnvironmentThreadShell;
  readonly project: EnvironmentProject | null;
  readonly focused: boolean;
  readonly onOpenChat: () => void;
  readonly onHide: () => void;
}

function failureMessage(result: unknown, fallback: string): string | null {
  const value = result as { _tag?: string };
  if (value?._tag !== "Failure") return null;
  if (isAtomCommandInterrupted(value as never)) return null;
  const failure = squashAtomCommandFailure(value as never) as unknown;
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

export function NeedsYouCard({ thread, project, focused, onOpenChat, onHide }: NeedsYouCardProps) {
  const projectTitle = project?.title ?? null;
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  // Subscribes to this thread's detail stream, which carries the live request.
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const approval = pending?.approvals[0] ?? null;
  const userInput = pending?.userInputs[0] ?? null;
  const since =
    approval?.createdAt ?? userInput?.createdAt ?? thread.pendingUserInputAt ?? thread.updatedAt;
  const kindLabel = approval ? "needs your ok" : "asked a question";

  return (
    <article
      id={cardDomId(thread)}
      className="gh-card"
      data-focused={focused ? "true" : "false"}
      aria-label={displayTitle(thread.title)}
    >
      <header className="gh-card-head">
        <ProjectIcon project={project} fallbackTitle={displayTitle(thread.title)} />
        <span className="gh-card-title">{displayTitle(thread.title)}</span>
        <span className="gh-time">{formatAgo(since)}</span>
        <button
          type="button"
          className="gh-icon-btn"
          aria-label="Hide this card on this device"
          onClick={onHide}
        >
          <CheckIcon aria-hidden />
        </button>
      </header>
      <div className="gh-card-body">
        <div className="gh-crumb">
          <span>{projectTitle ?? "Thread"}</span>
          <ChevronRightIcon aria-hidden />
          <span className="gh-crumb-kind">{kindLabel}</span>
        </div>
        {pending === null ? (
          <LoadingRequest onOpenChat={onOpenChat} />
        ) : approval ? (
          <ApprovalBody thread={thread} approval={approval} onOpenChat={onOpenChat} />
        ) : userInput ? (
          <QuestionBody thread={thread} userInput={userInput} onOpenChat={onOpenChat} />
        ) : waitsWithoutCard(thread) ? (
          <OnlyInChat onOpenChat={onOpenChat} />
        ) : (
          <div className="gh-sent">
            <CheckIcon aria-hidden />
            <span>Answered. The agent is carrying on.</span>
          </div>
        )}
      </div>
    </article>
  );
}

export function cardDomId(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) {
  return `gh-card-${thread.environmentId}-${thread.id}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/** The project's own icon (emoji, monogram or favicon), as T3 shows it. */
export function ProjectIcon({
  project,
  fallbackTitle,
}: {
  readonly project: EnvironmentProject | null;
  readonly fallbackTitle: string;
}) {
  if (!project) return <ProjectTile title={fallbackTitle} />;
  return (
    <span className="gh-project-icon" aria-hidden>
      <ProjectFavicon project={project} className="size-full" />
    </span>
  );
}

function ProjectTile({ title }: { readonly title: string }) {
  const letter = title.trim().charAt(0).toUpperCase() || "·";
  return (
    <span className="gh-tile" aria-hidden>
      {letter}
    </span>
  );
}

function LoadingRequest({ onOpenChat }: { readonly onOpenChat: () => void }) {
  return (
    <>
      <div className="gh-request">
        <div className="gh-request-label">Loading the request…</div>
      </div>
      <div className="gh-actions">
        <button type="button" className="gh-btn" onClick={onOpenChat}>
          Open chat
        </button>
      </div>
    </>
  );
}

function OnlyInChat({ onOpenChat }: { readonly onOpenChat: () => void }) {
  return (
    <>
      <div className="gh-request">
        <div className="gh-request-label">Only you can do this</div>
        <p className="gh-plain">
          The agent waits for something that is not a yes or no, such as a sign-in or a password.
          The chat shows what it needs.
        </p>
      </div>
      <div className="gh-actions">
        <button type="button" className="gh-btn" onClick={onOpenChat}>
          Open chat
        </button>
      </div>
    </>
  );
}

const APPROVAL_BUTTONS: ReadonlyArray<{
  readonly decision: ProviderApprovalDecision;
  readonly label: string;
}> = [
  { decision: "accept", label: "Approve" },
  { decision: "acceptForSession", label: "Always allow in this chat" },
  { decision: "decline", label: "Decline" },
];

function approvalKindLabel(approval: ThreadPendingApproval): string {
  switch (approval.requestKind) {
    case "command":
      return "Run command";
    case "file-change":
      return "Change files";
    case "file-read":
      return "Read files";
    default:
      return approval.pushHooks ? "Run push hooks" : "Permission";
  }
}

function ApprovalIcon({ approval }: { readonly approval: ThreadPendingApproval }) {
  if (approval.requestKind === "command") return <TerminalIcon aria-hidden />;
  if (approval.requestKind === "file-change") return <FileEditIcon aria-hidden />;
  return <ShieldQuestionIcon aria-hidden />;
}

function ApprovalSteps({ steps }: { readonly steps: ReadonlyArray<string> }) {
  if (steps.length === 1) return <p className="gh-plain">{steps[0]}</p>;
  return (
    <ol className="gh-plain gh-plain-steps">
      {steps.map((step, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- steps never reorder and two may read alike
        <li key={index}>{step}</li>
      ))}
    </ol>
  );
}

function ApprovalBody({
  thread,
  approval,
  onOpenChat,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly approval: ThreadPendingApproval;
  readonly onOpenChat: () => void;
}) {
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = approval.responseCapability === "live";
  const disabled = busy || !live || !canOperate;
  const explanation = explainApproval(approval);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const showDetails = explanation.showRaw || detailsOpen;

  // When a provider sends its own list of choices, only offer the ones it accepts. One tap here
  // never allows more than this request when the request is risky or not understood.
  const buttons = APPROVAL_BUTTONS.filter(
    (button) =>
      (approval.options === undefined ||
        approval.options.some((candidate) => candidate.decision === button.decision)) &&
      (button.decision !== "acceptForSession" || !explanation.showRaw),
  );
  const warnings = (approval.options ?? []).flatMap((option) =>
    option.warning && option.decision === "accept" ? [option.warning] : [],
  );

  const onDecide = async (decision: ProviderApprovalDecision) => {
    if (disabled) return;
    setBusy(true);
    setError(null);
    const result = await respond({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, requestId: approval.requestId, decision },
    });
    setError(failureMessage(result, "Couldn't send your decision."));
    setBusy(false);
  };

  return (
    <>
      <div className="gh-request">
        <div className="gh-request-label">
          <ApprovalIcon approval={approval} />
          <span>{approvalKindLabel(approval)}</span>
        </div>
        <ApprovalSteps steps={explanation.steps} />
        {explanation.risks.length > 0 || warnings.length > 0 ? (
          <ul className="gh-risks" aria-label="Before you approve">
            {[...explanation.risks, ...warnings].map((risk) => (
              <li key={risk}>
                <TriangleAlertIcon aria-hidden />
                <span>{risk}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {approval.reason ? (
          <div className="gh-request-note">The agent says: {approval.reason}</div>
        ) : null}
        {approval.detail ? (
          <>
            {explanation.showRaw ? null : (
              <button
                type="button"
                className="gh-link gh-details-toggle"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((open) => !open)}
              >
                {detailsOpen ? "Hide details" : "Show details"}
              </button>
            )}
            {showDetails ? (
              <div className="gh-code">
                <ApprovalText text={approval.detail} label="Exactly what the agent asked" />
              </div>
            ) : null}
          </>
        ) : null}
        {!live ? (
          <div className="gh-request-note">
            The agent's process has stopped. Open the chat to restart it.
          </div>
        ) : null}
      </div>
      <div className="gh-actions">
        {buttons.map((button) => (
          <button
            key={button.decision}
            type="button"
            className="gh-btn"
            disabled={disabled}
            onClick={() => void onDecide(button.decision)}
          >
            {button.label}
          </button>
        ))}
        <button type="button" className="gh-btn" onClick={onOpenChat}>
          Open chat
        </button>
      </div>
      {error ? (
        <p role="alert" className="gh-error">
          {error}
        </p>
      ) : null}
    </>
  );
}

function optionValue(option: { readonly label: string; readonly value?: string | undefined }) {
  return option.value ?? option.label;
}

function QuestionBody({
  thread,
  userInput,
  onOpenChat,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly userInput: ThreadPendingUserInput;
  readonly onOpenChat: () => void;
}) {
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const [drafts, setDrafts] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const questions = userInput.questions;
  // "message" is a question the agent left behind when it stopped. The answer starts it again.
  const live = userInput.responseCapability !== "not_resumable";
  const disabled = busy || !live || !canOperate;
  const single = questions.length === 1 && !questions[0]!.multiSelect;
  const customAllowed = questions.length === 1 && questions[0]!.allowCustomAnswer !== false;

  const submit = async (nextDrafts: Record<string, PendingUserInputDraftAnswer>) => {
    const answers = buildPendingUserInputAnswers(questions, nextDrafts);
    if (answers === null || disabled) return;
    setBusy(true);
    setError(null);
    const result = await respond({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, requestId: userInput.requestId, answers },
    });
    setError(failureMessage(result, "Couldn't send your answer."));
    setBusy(false);
  };

  const pick = (questionId: string, value: string, multi: boolean) => {
    const current = drafts[questionId]?.selectedOptionValues ?? [];
    const selected = multi
      ? current.includes(value)
        ? current.filter((entry) => entry !== value)
        : [...current, value]
      : [value];
    const next = { ...drafts, [questionId]: { selectedOptionValues: selected } };
    setDrafts(next);
    // One single-choice question answers with one tap.
    if (single) void submit(next);
  };

  const ready = buildPendingUserInputAnswers(questions, drafts) !== null;

  return (
    <>
      <div className="gh-request">
        {questions.map((question) => {
          const selected = drafts[question.id]?.selectedOptionValues ?? [];
          return (
            <div key={question.id} className="gh-question">
              <div className="gh-request-label">
                {questions.length > 1 ? <MessageCircleQuestionIcon aria-hidden /> : null}
                <span>{question.header}</span>
              </div>
              <div>{question.question}</div>
              {questions.length > 1 || question.multiSelect ? (
                <div className="gh-question-options">
                  {question.options.map((option) => (
                    <button
                      key={optionValue(option)}
                      type="button"
                      className="gh-btn"
                      data-selected={selected.includes(optionValue(option)) ? "true" : "false"}
                      disabled={disabled}
                      onClick={() => pick(question.id, optionValue(option), question.multiSelect)}
                    >
                      {selected.includes(optionValue(option)) ? <CheckIcon aria-hidden /> : null}
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        {!live ? (
          <div className="gh-request-note">
            The agent's process has stopped. Open the chat to answer there.
          </div>
        ) : null}
      </div>
      <div className="gh-actions">
        {single ? (
          questions[0]!.options.map((option) => (
            <button
              key={optionValue(option)}
              type="button"
              className="gh-btn"
              disabled={disabled}
              onClick={() => pick(questions[0]!.id, optionValue(option), false)}
            >
              {option.label}
            </button>
          ))
        ) : (
          <button
            type="button"
            className="gh-btn"
            data-variant="primary"
            disabled={disabled || !ready}
            onClick={() => void submit(drafts)}
          >
            Send answer
          </button>
        )}
        {customAllowed ? (
          <button
            type="button"
            className="gh-btn"
            disabled={disabled}
            onClick={() => setOtherOpen((open) => !open)}
          >
            <CornerUpLeftIcon aria-hidden />
            Other…
          </button>
        ) : null}
        <button type="button" className="gh-btn" onClick={onOpenChat}>
          Open chat
        </button>
      </div>
      {otherOpen && customAllowed ? (
        <form
          className="gh-other"
          onSubmit={(event) => {
            event.preventDefault();
            const text = otherText.trim();
            if (!text) return;
            void submit({ [questions[0]!.id]: { customAnswer: text } });
          }}
        >
          <input
            className="gh-input"
            autoFocus
            value={otherText}
            placeholder="Type your own answer"
            onChange={(event) => setOtherText(event.target.value)}
            disabled={disabled}
          />
          <button
            type="submit"
            className="gh-btn"
            data-variant="primary"
            disabled={disabled || otherText.trim().length === 0}
          >
            Send
          </button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="gh-error">
          {error}
        </p>
      ) : null}
    </>
  );
}
