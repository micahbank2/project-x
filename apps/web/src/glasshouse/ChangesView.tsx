import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { JobCopyFile, ProjectChange } from "@t3tools/tasks-contracts/v1";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { Undo2Icon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { dayOf, inTheWay, undoChange } from "./changes";
import { FactoryFrame } from "./FactoryFrame";
import { ChangedFiles } from "./JobCopyParts";
import { type Notice, NoticeBar } from "./NoticeBar";
import { projectKey } from "./ProjectPicker";
import { PutOnline } from "./PutOnline";
import { TitleEmoji } from "./TitleEmoji";
import { useNow } from "./useNow";

const message = (cause: unknown, otherwise: string) =>
  cause instanceof Error && cause.message ? cause.message : otherwise;

/** The Factory's way in: the same list, with a way back to the board. */
export function ChangesView(props: {
  readonly project: EnvironmentProject;
  readonly title: ReactNode;
  readonly onClose: () => void;
}) {
  return (
    <FactoryFrame
      header={
        <>
          <div className="min-w-0 flex-1">
            <div className="hidden items-center gap-2 md:flex">{props.title}</div>
          </div>
          <Button size="sm" variant="outline" className="shrink-0" onClick={props.onClose}>
            Back to the work
          </Button>
        </>
      }
    >
      <div className="scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-auto px-5 pt-5 pb-10 text-sm">
        <div className="mx-auto max-w-3xl">
          <h1 className="pb-1 text-xl font-semibold">Changes</h1>
          <ChangeList project={props.project} />
        </div>
      </div>
    </FactoryFrame>
  );
}

/** Everything that went into one project, newest first. Each can be taken out on its own. */
export function ChangeList(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const { environmentId, id: projectId } = project;
  const now = useNow();
  // Undefined until the project's computer answered, null when it keeps no saved versions.
  const [changes, setChanges] = useState<ReadonlyArray<ProjectChange> | null>();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const canChange = readTasksWebAccess(environmentId).canMutateTasks;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the project's history from its computer
  useEffect(() => {
    let stale = false;
    readTasksWebClient(environmentId)
      .agents.projectChanges({ projectId })
      .then(
        (result) => !stale && setChanges(result.changes),
        (cause: unknown) =>
          !stale && setError(message(cause, "Your changes didn't load. Go back and try again.")),
      );
    return () => {
      stale = true;
    };
  }, [environmentId, projectId]);

  const flip = async (change: ProjectChange) => {
    const undo = !change.undone;
    const { agents } = readTasksWebClient(environmentId);
    setBusy(change.id);
    setError(null);
    setNotice(null);
    try {
      const { clashes } = await undoChange({ environmentId, projectId, id: change.id }, undo);
      if (clashes.length > 0) setError(inTheWay(clashes));
      else {
        setChanges((before) =>
          before?.map((entry) => (entry.id === change.id ? { ...entry, undone: undo } : entry)),
        );
        const page = await agents.siteLook({ projectId }).catch(() => null);
        const old = page?.site?.changed === true;
        setNotice({
          message: `${undo ? "Taken out" : "Back in"}: ${change.title}.${old ? " The page online still shows the old version." : ""}`,
          undoKey: null,
          online: old ? projectKey(project) : null,
        });
      }
    } catch (cause) {
      setError(message(cause, "That didn't work, and nothing was changed. Try again."));
    }
    setBusy(null);
  };

  const days = [...new Set(changes?.map(({ at }) => dayOf(at, now)))];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        Everything that went into {project.title}. Take one thing out, and the rest stays.
      </p>
      {error ? (
        <p role="alert" className="wrap-anywhere text-warning-foreground">
          {error}
        </p>
      ) : null}
      {notice ? (
        <NoticeBar
          key={notice.message}
          notice={notice}
          onUndo={() => undefined}
          onOnline={() => setOnline(true)}
        />
      ) : null}
      {online ? (
        <PutOnline
          projects={[project]}
          start={projectKey(project)}
          onClose={() => setOnline(false)}
        />
      ) : null}
      {changes === undefined && error === null ? (
        <p role="status" className="text-muted-foreground">
          Loading your changes…
        </p>
      ) : changes === null ? (
        <p className="text-muted-foreground">
          This project keeps no saved versions yet, so there is nothing to undo. Ask a chat to set
          up Git and save a first version.
        </p>
      ) : changes?.length === 0 ? (
        <p className="text-muted-foreground">Nothing went in yet.</p>
      ) : null}
      {days.map((day) => (
        <section key={day} aria-label={day}>
          <h2 className="flex h-8 items-center px-1 text-muted-foreground">{day}</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {changes
              ?.filter(({ at }) => dayOf(at, now) === day)
              .map((change) => (
                <Row
                  key={change.id}
                  project={project}
                  change={change}
                  busy={busy === change.id}
                  disabled={!canChange || busy !== null}
                  onFlip={() => void flip(change)}
                />
              ))}
          </ul>
        </section>
      ))}
      {changes ? (
        <p className="px-1 text-xs text-muted-foreground">
          What a chat changes in your project directly shows up here once it is saved as a version.
        </p>
      ) : null}
    </div>
  );
}

function Row(props: {
  readonly project: EnvironmentProject;
  readonly change: ProjectChange;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onFlip: () => void;
}) {
  const { change, project } = props;
  const [files, setFiles] = useState<ReadonlyArray<JobCopyFile> | string | null>(null);
  const [open, setOpen] = useState(false);
  // Git's own word for a first version says nothing to a person.
  const title = change.canUndo ? change.title : "Project started";
  const show = () => {
    setOpen(!open);
    if (Array.isArray(files)) return;
    readTasksWebClient(project.environmentId)
      .agents.projectChangeFiles({ projectId: project.id, id: change.id })
      .then(
        (result) => setFiles(result.files),
        (cause: unknown) => setFiles(message(cause, "Couldn't read what this changed.")),
      );
  };
  const time = new Date(change.at * 1000).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <li className="flex flex-col gap-3 px-3 py-2.5">
      <div className="flex min-h-9 items-center gap-3">
        <TitleEmoji title={title} className="size-5" />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block font-medium wrap-anywhere",
              change.undone && "text-muted-foreground line-through",
            )}
          >
            {title}
          </span>
          <span className="block text-xs text-muted-foreground">
            {time}, {change.taskId === null ? "saved version" : "from a job"}
            {change.undone ? ". Not in your app now." : null}
          </span>
        </span>
        {change.canUndo ? (
          <>
            <Button size="sm" variant="ghost-muted" aria-expanded={open} onClick={show}>
              {open ? "Hide files" : "Files"}
            </Button>
            <Button size="sm" variant="outline" disabled={props.disabled} onClick={props.onFlip}>
              {change.undone ? null : <Undo2Icon />}
              {props.busy ? "One moment…" : change.undone ? "Put it back" : "Undo"}
            </Button>
          </>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">Where it started</span>
        )}
      </div>
      {!open ? null : files === null ? (
        <p className="text-muted-foreground">Reading the files…</p>
      ) : typeof files === "string" ? (
        <p className="text-warning-foreground">{files}</p>
      ) : (
        <ChangedFiles files={files} added />
      )}
    </li>
  );
}
