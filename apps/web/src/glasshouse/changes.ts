import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { readTasksWebClient } from "@t3tools/tasks-web/environment";

/** Something in a project that can be taken out. */
export interface AddedChange {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly id: string;
}

export const undoChange = ({ environmentId, projectId, id }: AddedChange, undo: boolean) =>
  readTasksWebClient(environmentId).agents.projectChangeUndo({ projectId, id, undo });

export const inTheWay = (files: ReadonlyArray<string>) =>
  `Something newer changed the same place in ${files.join(", ")}, so nothing was touched. Ask your lead to sort it out.`;

/** The day a change went in, as a heading. */
export function dayOf(seconds: number, now: number): string {
  const day = new Date(seconds * 1000);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    ...(day.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}
