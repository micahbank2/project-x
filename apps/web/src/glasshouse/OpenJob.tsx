import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts";
import { TaskTabPanel } from "@t3tools/tasks-web/taskTab";
import type { TaskId } from "@t3tools/tasks-contracts/v1";
import { useNavigate } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";

import { Button } from "../components/ui/button";
import { buildThreadRouteParams } from "../threadRoutes";
import { DecisionDetail } from "./DecisionDetail";
import type { JobCard } from "./factory";
import type { Decision } from "./inbox";
import { LiveCard } from "./LiveCard";
import { type Notice, NoticeBar } from "./NoticeBar";
import { projectKey } from "./ProjectPicker";
import { bringBack, putAside, tomorrowMorning } from "./putAside";
import { PutOnline } from "./PutOnline";
import { StoryView } from "./StoryView";

/** The job a card stands for, beside the board: what it needs from the person, or its details. */
export function OpenJob(props: {
  readonly project: EnvironmentProject;
  /** The project's lead, or any chat of the project. */
  readonly chatId: ThreadId;
  /** Null for a question asked in a chat. */
  readonly taskId: string | null;
  readonly title: string;
  readonly decision: Decision | null;
  /** The job while a worker is on it. */
  readonly working: JobCard | null;
  /** The job after its work went in. */
  readonly finished: TaskId | null;
  readonly onClose: () => void;
  readonly style: CSSProperties | undefined;
}) {
  const { project, taskId, decision } = props;
  const { environmentId } = project;
  const navigate = useNavigate();
  const [details, setDetails] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // An answer takes a moment to reach the board, so the answered question is not asked again.
  const [settled, setSettled] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const asking = decision !== null && decision.marker !== settled ? decision : null;
  const workerChat = asking === null ? (props.working?.threadId ?? null) : null;
  // While somebody works, what the worker was told stays folded under the live card.
  const showsDetails = taskId !== null && (details || (asking === null && workerChat === null));
  const openChat = (threadId: ThreadId) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });

  const done = (answered: Decision, next: Notice) => {
    setSettled(answered.marker);
    setNotice(next);
    setDetails(false);
  };

  return (
    <aside
      aria-label={props.title}
      style={props.style}
      className="flex min-h-0 w-full flex-col border-border lg:w-[var(--panel-width,26rem)] lg:max-w-[calc(100%-240px)] lg:min-w-80 lg:shrink-0 lg:border-s xl:max-w-[calc(100%-520px)] 2xl:w-[var(--panel-width,32rem)]"
    >
      <div className="flex h-12 shrink-0 items-center gap-1 ps-4 pe-2 text-sm">
        <p className="min-w-0 flex-1 truncate font-medium">
          {showsDetails && workerChat === null ? "Job details" : asking ? "Needs you" : props.title}
        </p>
        {asking !== null && taskId !== null ? (
          <Button size="sm" variant="ghost-muted" onClick={() => setDetails(!details)}>
            {details ? "Back" : "Details"}
          </Button>
        ) : null}
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label="Close"
          title="Close"
          onClick={props.onClose}
        >
          <XIcon />
        </Button>
      </div>
      {notice ? (
        <div className="px-4 pb-3">
          <NoticeBar
            key={notice.message + (notice.change?.id ?? "")}
            notice={notice}
            onOnline={() => setOnline(true)}
            onUndo={(key) => {
              bringBack(key);
              setSettled(null);
              setNotice(null);
            }}
          />
        </div>
      ) : null}
      {online ? (
        <PutOnline
          projects={[project]}
          start={projectKey(project)}
          onClose={() => setOnline(false)}
        />
      ) : null}
      {workerChat === null ? null : (
        <LiveCard
          environmentId={environmentId}
          threadId={workerChat}
          who={props.working?.worker ?? "A worker"}
          onOpenChat={() => openChat(workerChat)}
        />
      )}
      {workerChat !== null && taskId !== null ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="mx-1.5 mb-2 shrink-0 self-start"
          aria-expanded={showsDetails}
          onClick={() => setDetails(!details)}
        >
          {details ? "Hide what the worker was told" : "Show what the worker was told"}
        </Button>
      ) : null}
      {props.finished !== null && workerChat === null && asking === null ? (
        <div className="scrollbar-gutter-both max-h-3/5 shrink-0 overflow-y-auto px-4 pb-3 text-sm">
          <StoryView environmentId={environmentId} taskId={props.finished} />
        </div>
      ) : null}
      {showsDetails ? (
        <TaskTabPanel
          environmentId={environmentId}
          threadId={props.chatId}
          projectId={project.id}
          instanceId={`${environmentId}:${taskId}`}
          fileWindows
        />
      ) : asking ? (
        <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto px-2 pb-8">
          <DecisionDetail
            key={`${asking.key}@${asking.marker}`}
            decision={asking}
            onSettled={(message, added) =>
              done(asking, {
                message,
                undoKey: null,
                online: added ? projectKey(project) : null,
                change: added ?? null,
              })
            }
            onTomorrow={() => {
              putAside(asking, { until: tomorrowMorning() });
              done(asking, {
                message: "Home will ask again tomorrow morning.",
                undoKey: asking.key,
              });
            }}
            onRemove={(reason) => {
              putAside(asking, { reason });
              done(asking, { message: "Removed from Home.", undoKey: asking.key });
            }}
            openChat={openChat}
          />
        </div>
      ) : notice === null && workerChat === null ? (
        <p className="px-4 text-sm text-muted-foreground">Nothing is waiting here any more.</p>
      ) : null}
    </aside>
  );
}
