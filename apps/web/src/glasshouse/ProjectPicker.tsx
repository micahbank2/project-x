import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";

import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { TitleEmoji } from "./TitleEmoji";

export const projectKey = (project: Pick<EnvironmentProject, "environmentId" | "id">) =>
  `${project.environmentId}:${project.id}`;

/** The planner's own hidden project holds tasks, not an app. */
export const isRealProject = (project: Pick<EnvironmentProject, "workspaceRoot">) =>
  !/[/\\]tasks-inbox[/\\]?$/.test(project.workspaceRoot);

interface ProjectChoice {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly project: EnvironmentProject;
  readonly onPick: (key: string) => void;
}

/** The project select of a page header. */
export function HeaderProjectSelect({ projects, project, onPick }: ProjectChoice) {
  return (
    <Select
      value={projectKey(project)}
      onValueChange={(value) => {
        if (value !== null) onPick(value);
      }}
    >
      <SelectTrigger size="sm" className="w-44 min-w-16 shrink" aria-label="Project">
        <SelectValue>
          <ProjectName title={project.title} />
        </SelectValue>
      </SelectTrigger>
      <ProjectOptions projects={projects} />
    </Select>
  );
}

function ProjectOptions(props: { readonly projects: ReadonlyArray<EnvironmentProject> }) {
  return (
    <SelectPopup>
      {props.projects.map((entry) => (
        <SelectItem key={projectKey(entry)} value={projectKey(entry)}>
          <ProjectName title={entry.title} />
        </SelectItem>
      ))}
    </SelectPopup>
  );
}

export function ProjectPicker(props: ProjectChoice & { readonly disabled: boolean }) {
  const { projects, project } = props;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-medium">Which project?</p>
      <Select
        value={projectKey(project)}
        onValueChange={(value) => {
          if (value !== null) props.onPick(value);
        }}
      >
        <SelectTrigger aria-label="Which project?" disabled={props.disabled}>
          <SelectValue>
            <ProjectName title={project.title} />
          </SelectValue>
        </SelectTrigger>
        <ProjectOptions projects={projects} />
      </Select>
    </div>
  );
}

function ProjectName(props: { readonly title: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <TitleEmoji title={props.title} className="size-5" />
      <span className="truncate">{props.title}</span>
    </span>
  );
}
