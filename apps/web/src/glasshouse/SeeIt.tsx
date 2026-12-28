import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { filePreviewShowChangeMessage } from "@t3tools/shared/htmlRender";
import type { JobCopyState } from "@t3tools/tasks-contracts/v1";
import { MonitorIcon, SmartphoneIcon, XIcon } from "lucide-react";
import { lazy, type ReactNode, Suspense, type SyntheticEvent, useState } from "react";

import { Button } from "../components/ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../components/ui/dialog";
import { cn } from "../lib/utils";

// The file preview brings every viewer with it, and most cards have no page.
const PagePreview = lazy(() =>
  import("../components/files/FilePreviewPanel").then(({ WorkspaceBrowserPreview }) => ({
    default: WorkspaceBrowserPreview,
  })),
);

interface SeeItProps {
  readonly environmentId: EnvironmentId;
  /** Null for a page in the project's own folder, which `page.path` is then relative to. */
  readonly threadId: ThreadId | null;
  readonly page: NonNullable<JobCopyState["page"]>;
  readonly title: string;
  /** Changes when the page does, so an open page shows the new version. */
  readonly version?: string | null;
  readonly className?: string;
  readonly children?: ReactNode;
}

/** A page as a browser shows it: a job's own copy before it is added, or the project itself. */
export function SeeIt(props: SeeItProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className={cn(
          "flex h-96 flex-col overflow-hidden rounded-lg border border-border bg-background",
          props.className,
        )}
      >
        <Page {...props} />
      </div>
      <div className="-ms-2.5 flex flex-wrap items-center">
        <Button size="sm" variant="ghost-muted" onClick={() => setOpen(true)}>
          See it bigger
        </Button>
        {props.children}
      </div>
      {open ? (
        <BigView title={props.title} onClose={() => setOpen(false)}>
          <Page {...props} />
        </BigView>
      ) : null}
    </div>
  );
}

function Page(props: SeeItProps) {
  const { words } = props.page;
  // The page is another origin's, so it has to be asked to scroll to what is new.
  const showChange = (event: SyntheticEvent) => {
    if (words?.length && event.target instanceof HTMLIFrameElement)
      event.target.contentWindow?.postMessage(filePreviewShowChangeMessage(words), "*");
  };
  return (
    <div className="contents" onLoadCapture={showChange}>
      <Suspense fallback={<p className="p-3 text-muted-foreground">Opening the page…</p>}>
        <PagePreview
          environmentId={props.environmentId}
          threadRef={
            props.threadId === null
              ? undefined
              : scopeThreadRef(props.environmentId, props.threadId)
          }
          draft={props.threadId === null}
          absolutePath={props.page.path}
          workspaceRoot={props.page.folder}
          title={props.title}
          workspaceMutationId={props.version ?? null}
        />
      </Suspense>
    </div>
  );
}

/** Something to look at in the size of a computer or a phone. */
export function BigView(props: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const [phone, setPhone] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogPopup
        variant="media"
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="row-start-1"
      >
        <DialogTitle className="sr-only">{props.title}</DialogTitle>
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="overlay"
              aria-pressed={!phone}
              onClick={() => setPhone(false)}
            >
              <MonitorIcon /> Computer
            </Button>
            <Button size="sm" variant="overlay" aria-pressed={phone} onClick={() => setPhone(true)}>
              <SmartphoneIcon /> Phone
            </Button>
            <Button size="sm" variant="overlay" onClick={props.onClose}>
              <XIcon /> Close
            </Button>
          </div>
          <div
            className={cn(
              "flex h-[80vh] max-w-[92vw] flex-col overflow-hidden rounded-lg bg-background shadow-2xl",
              phone ? "w-96" : "w-7xl",
            )}
          >
            {props.children}
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
