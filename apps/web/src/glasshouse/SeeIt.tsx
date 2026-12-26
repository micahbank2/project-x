import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { JobCopyState } from "@t3tools/tasks-contracts/v1";
import { MonitorIcon, SmartphoneIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";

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
  readonly threadId: ThreadId;
  readonly page: NonNullable<JobCopyState["page"]>;
  readonly title: string;
}

/** The finished page itself, from the job's own copy, before any of it is in the app. */
export function SeeIt(props: SeeItProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-96 flex-col overflow-hidden rounded-lg border border-border bg-background">
        <Page {...props} />
      </div>
      <Button
        size="sm"
        variant="ghost-muted"
        className="-ms-2.5 self-start"
        onClick={() => setOpen(true)}
      >
        See it bigger
      </Button>
      {open ? <BigView {...props} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function Page(props: SeeItProps) {
  return (
    <Suspense fallback={<p className="p-3 text-muted-foreground">Opening the page…</p>}>
      <PagePreview
        environmentId={props.environmentId}
        threadRef={scopeThreadRef(props.environmentId, props.threadId)}
        draft={false}
        absolutePath={props.page.path}
        workspaceRoot={props.page.folder}
        title={props.title}
        workspaceMutationId={null}
      />
    </Suspense>
  );
}

function BigView(props: SeeItProps & { readonly onClose: () => void }) {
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
            <Page {...props} />
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
