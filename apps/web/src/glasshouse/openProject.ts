import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { AnyRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";

import { setLocalStorageItem } from "../hooks/useLocalStorage";

type Project = Pick<EnvironmentProject, "environmentId" | "id">;

export const projectKey = (project: Project) => `${project.environmentId}:${project.id}`;

/** The project that the Factory shows. */
export const FACTORY_PROJECT_KEY = "project-x.factory.project";

export const openProjectPage = (router: AnyRouter, project: Project) =>
  void router.navigate({ to: "/project", search: { project: projectKey(project) } } as never);

/** The four steps from an idea to a plan. Without a project it asks for a new idea. */
export const openIdea = (router: AnyRouter, project: Project | null) =>
  void router.navigate({
    to: "/start",
    search: project === null ? {} : { project: projectKey(project) },
  } as never);

/** Opens a section of the Tasks page, which keeps the last one it showed. */
export const openTasksSection = (router: AnyRouter, section: "factory" | "automations") => {
  setLocalStorageItem("tasks.table.section", section, Schema.String);
  void router.navigate({ to: "/tasks" } as never);
};

export const openFactory = (router: AnyRouter, project: Project) => {
  setLocalStorageItem(FACTORY_PROJECT_KEY, projectKey(project), Schema.String);
  openTasksSection(router, "factory");
};
