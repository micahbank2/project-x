import type { ReactNode } from "react";

import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";

export function FactoryFrame(props: { readonly header: ReactNode; readonly children: ReactNode }) {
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
