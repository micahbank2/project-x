import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { SiteState } from "@t3tools/tasks-contracts/v1";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { CheckIcon, CopyIcon, ExternalLinkIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { ensureLocalApi } from "../localApi";
import { useProjects } from "../state/entities";
import { isRealProject, projectKey, ProjectPicker } from "./ProjectPicker";

/** The projects whose page this person may put online. */
export function useOnlineProjects(): ReadonlyArray<EnvironmentProject> {
  return useProjects().filter(
    (project) =>
      isRealProject(project) && readTasksWebAccess(project.environmentId).canMutateAgents,
  );
}

/** Puts a project's finished page where other people can open it. */
export function PutOnline(props: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  /** The project to start with, by `projectKey`. */
  readonly start: string | null;
  readonly onClose: () => void;
}) {
  const { projects } = props;
  const [chosen, setChosen] = useState(props.start);
  const [busy, setBusy] = useState(false);
  const project = projects.find((entry) => projectKey(entry) === chosen) ?? projects[0];
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && props.onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Put it online</DialogTitle>
          <DialogDescription>
            Your page gets a link that anyone can open, on any phone or computer.
          </DialogDescription>
        </DialogHeader>
        {project === undefined ? null : (
          <Site
            key={projectKey(project)}
            project={project}
            busy={busy}
            setBusy={setBusy}
            onClose={props.onClose}
            picker={
              <ProjectPicker
                projects={projects}
                project={project}
                disabled={busy}
                onPick={setChosen}
              />
            }
          />
        )}
      </DialogPopup>
    </Dialog>
  );
}

const WHEN = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  hour: "numeric",
  minute: "2-digit",
});

function Site(props: {
  readonly project: EnvironmentProject;
  readonly picker: React.ReactNode;
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  readonly onClose: () => void;
}) {
  const { busy, setBusy } = props;
  const { environmentId, id: projectId } = props.project;
  const [state, setState] = useState<SiteState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const { agents } = readTasksWebClient(environmentId);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the project's computer what is online
  useEffect(() => {
    let current = true;
    readTasksWebClient(environmentId)
      .agents.siteLook({ projectId })
      .then(
        (next) => current && setState(next),
        (cause: unknown) => current && setError(messageOf(cause)),
      );
    return () => {
      current = false;
    };
  }, [environmentId, projectId]);

  const run = async (work: () => Promise<SiteState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await work());
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const site = state?.site ?? null;
  const digest = state?.digest ?? null;
  const canPut = digest !== null && (site === null || site.changed);

  return (
    <>
      <DialogPanel>
        <div className="flex flex-col gap-4 text-sm">
          {props.picker}
          {state === null && error === null ? (
            <p role="status" className="text-muted-foreground">
              Looking at your page…
            </p>
          ) : null}
          {site ? <Link url={site.url} /> : null}
          {site?.changed ? <p>Your page changed since. People still see the old one.</p> : null}
          {state?.problem ? (
            <p role="alert" className="text-warning-foreground">
              {state.problem}
            </p>
          ) : null}
          {canPut && state ? <BeforeYouDo state={state} first={site === null} /> : null}
          {site?.expiresAt && state ? (
            <KeepIt
              expiresAt={site.expiresAt}
              email={state.email}
              busy={busy}
              onKeep={(input) => run(() => agents.siteKeep({ projectId, ...input }))}
            />
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        {site === null ? null : removing ? (
          <Button
            variant="destructive-outline"
            disabled={busy}
            onClick={() =>
              void run(() => agents.siteRemove({ projectId })).then((done) => {
                if (done) setRemoving(false);
              })
            }
          >
            Yes, the link should stop working
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => setRemoving(true)}>
            Take it offline
          </Button>
        )}
        {canPut ? (
          <Button
            disabled={busy}
            onClick={() => void run(() => agents.sitePut({ projectId, digest }))}
          >
            {busy ? "Working…" : site === null ? "Put it online" : "Put the new version online"}
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={props.onClose}>
            Close
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

const messageOf = (cause: unknown) =>
  cause instanceof Error && cause.message ? cause.message : "That didn't work. Try again.";

function BeforeYouDo(props: { readonly state: SiteState; readonly first: boolean }) {
  const { warnings, email } = props.state;
  const files = props.state.files ?? [];
  return (
    <>
      {warnings.length > 0 ? (
        <ul
          aria-label="Check this first"
          className="flex flex-col gap-1.5 rounded-xl border border-warning/30 bg-warning-surface px-3 py-2.5 text-warning-foreground"
        >
          {warnings.map((warning) => (
            <li key={warning} className="flex gap-2">
              <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <p className="font-medium">
          {files.length === 1 ? "This 1 file goes public" : `These ${files.length} files go public`}
        </p>
        <ul className="max-h-32 overflow-auto rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs">
          {files.map((file) => (
            <li key={file} className="break-all">
              {file}
            </li>
          ))}
        </ul>
      </div>
      {props.first ? (
        <p className="text-muted-foreground">
          The files go to{" "}
          <a
            href="https://here.now/terms"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4"
          >
            here.now
          </a>
          , a free service that shows web pages. It isn't part of Project X.{" "}
          {email === null
            ? "The link works for 24 hours. After that you can keep it for good with your email."
            : `The link stays, under ${email}.`}
        </p>
      ) : null}
    </>
  );
}

function Link(props: { readonly url: string }) {
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
      <p className="flex items-center gap-2 font-medium">
        <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
        Your page is online
      </p>
      <p className="break-all select-text">{props.url}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => copyToClipboard(props.url, undefined)}>
          <CopyIcon />
          {isCopied ? "Copied" : "Copy the link"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void ensureLocalApi().shell.openExternal(props.url)}
        >
          <ExternalLinkIcon />
          Open it
        </Button>
      </div>
    </div>
  );
}

function KeepIt(props: {
  readonly expiresAt: string;
  readonly email: string | null;
  readonly busy: boolean;
  readonly onKeep: (input: { readonly email?: string; readonly code?: string }) => Promise<boolean>;
}) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const ends = (
    <p>
      The link stops working{" "}
      <span className="font-medium">{WHEN.format(new Date(props.expiresAt))}</span>.
    </p>
  );
  if (props.email !== null)
    return (
      <div className="flex flex-col items-start gap-2">
        {ends}
        <Button size="sm" disabled={props.busy} onClick={() => void props.onKeep({})}>
          Keep it for good
        </Button>
      </div>
    );
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (sentTo !== null) void props.onKeep({ email: sentTo, code: code.trim() });
        else
          void props.onKeep({ email: email.trim() }).then((done) => {
            if (done) setSentTo(email.trim());
          });
      }}
    >
      {ends}
      <p className="text-muted-foreground">
        {sentTo === null
          ? "Want to keep it for good? here.now emails you a code and makes a free account. No password."
          : `here.now sent a code to ${sentTo}. Type it here.`}
      </p>
      <div className="flex items-center gap-2">
        {sentTo === null ? (
          <Input
            type="email"
            aria-label="Your email"
            placeholder="Your email"
            value={email}
            disabled={props.busy}
            onChange={(event) => setEmail(event.target.value)}
          />
        ) : (
          <Input
            aria-label="The code"
            placeholder="The code"
            autoComplete="one-time-code"
            value={code}
            disabled={props.busy}
            onChange={(event) => setCode(event.target.value)}
          />
        )}
        <Button
          type="submit"
          className="shrink-0"
          disabled={props.busy || (sentTo === null ? email : code).trim() === ""}
        >
          {sentTo === null ? "Email me a code" : "Keep it"}
        </Button>
      </div>
      {sentTo === null ? null : (
        <Button
          type="button"
          size="sm"
          variant="ghost-muted"
          className="-ms-2.5 self-start"
          disabled={props.busy}
          onClick={() => setSentTo(null)}
        >
          Use another email or get a new code
        </Button>
      )}
    </form>
  );
}
