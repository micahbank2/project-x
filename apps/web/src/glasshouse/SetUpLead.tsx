import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { DEFAULT_RUNTIME_MODE, type VcsStatusResult } from "@t3tools/contracts";
import { type Bot, defaultBotAppearance, TaskAgentId } from "@t3tools/tasks-contracts/v1";
import { botsChanged, useBotSectionLists } from "@t3tools/tasks-web/botData";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { useNavigate } from "@tanstack/react-router";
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
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { randomUUID } from "../lib/utils";
import { resolveDefaultProviderModelSelection } from "../providerInstances";
import { useProjects, waitForThreadShell } from "../state/entities";
import { useEnvironmentProviders } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { vcsEnvironment } from "../state/vcs";
import { buildThreadRouteParams } from "../threadRoutes";
import { hasEarlierInstructions, LEAD_INSTRUCTIONS, LEAD_ROLE } from "./leadInstructions";
import { TitleEmoji } from "./TitleEmoji";

const isLead = (bot: Bot) =>
  bot.agent.config.role === LEAD_ROLE || bot.agent.name.trim().toLowerCase() === "lead";
const keyOf = (project: EnvironmentProject) => `${project.environmentId}:${project.id}`;

/** Why jobs in this project would get no copy of their own, and so change the app right away. */
function withoutCopies(
  git: Pick<VcsStatusResult, "isRepo" | "headSha" | "workingTree">,
  folder: string,
): string | null {
  if (!git.isRepo || git.headSha === undefined)
    return `This project doesn't keep saved versions yet, so workers would change your app right away. Open a chat in it and say: "Start keeping saved versions of this project with Git, and save the first one." Then come back here.`;
  const root = git.workingTree.rootPath;
  return root !== undefined && folder.startsWith(root) && /^[/\\]./.test(folder.slice(root.length))
    ? "This project is a folder inside a bigger project, so workers would change your app right away. Add the bigger project and set up the lead there."
    : null;
}

const updating = new Set<string>();

/** Gives leads that nobody edited this version's instructions. */
function useCurrentInstructions(lists: ReturnType<typeof useBotSectionLists>) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves to the computer the lead lives on, once per lead
  useEffect(() => {
    for (const { environmentId, bots } of lists)
      for (const { agent, projectId, allowedProjectIds } of bots) {
        if (!hasEarlierInstructions(agent.config.instructions) || updating.has(agent.id)) continue;
        if (!readTasksWebAccess(environmentId).canMutateAgents) continue;
        updating.add(agent.id);
        readTasksWebClient(environmentId)
          .bots.save({
            id: agent.id,
            projectId,
            allowedProjectIds,
            name: agent.name,
            config: { ...agent.config, instructions: LEAD_INSTRUCTIONS },
          })
          .then(botsChanged, () => updating.delete(agent.id));
      }
  }, [lists]);
}

/** Offers a lead for the projects that have none. Gone once every project has one. */
export function SetUpLead() {
  const projects = useProjects();
  const lists = useBotSectionLists([...new Set(projects.map((project) => project.environmentId))]);
  useCurrentInstructions(lists);
  const [open, setOpen] = useState(false);
  // A computer whose bots did not load may have a lead already, so it offers none.
  const without = projects.filter((project) => {
    const list = lists.find(({ environmentId }) => environmentId === project.environmentId);
    return (
      list?.loaded === true &&
      readTasksWebAccess(project.environmentId).canMutateAgents &&
      !/[/\\]tasks-inbox[/\\]?$/.test(project.workspaceRoot) &&
      !list.bots.some((bot) => bot.projectId === project.id && isLead(bot))
    );
  });
  if (without.length === 0 && !open) return null;
  return (
    <>
      <Button size="sm" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
        Set up a lead
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <LeadForm projects={without} onClose={() => setOpen(false)} />
        </DialogPopup>
      </Dialog>
    </>
  );
}

function LeadForm(props: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly onClose: () => void;
}) {
  // The new lead takes its project off the list before its chat opens, so the choice is kept.
  const [projects] = useState(props.projects);
  const [chosen, setChosen] = useState(() => keyOf(projects[0]!));
  const project = projects.find((entry) => keyOf(entry) === chosen) ?? projects[0]!;
  const { environmentId } = project;
  const navigate = useNavigate();
  const providers = useEnvironmentProviders().get(environmentId);
  const git = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd: project.workspaceRoot } }),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const model =
    project.defaultModelSelection ?? resolveDefaultProviderModelSelection(providers ?? [], null);
  const problem = git.data === null ? null : withoutCopies(git.data, project.workspaceRoot);

  const create = async () => {
    if (model === null) return;
    setBusy(true);
    setError(null);
    try {
      const id = TaskAgentId.make(`bot:${randomUUID()}`);
      const saved = await readTasksWebClient(environmentId).bots.save({
        id,
        projectId: project.id,
        allowedProjectIds: [project.id],
        name: `${project.title} lead`,
        appearance: defaultBotAppearance(id),
        config: {
          role: LEAD_ROLE,
          instructions: LEAD_INSTRUCTIONS,
          modelSelection: model,
          runtimeMode: DEFAULT_RUNTIME_MODE,
        },
      });
      botsChanged();
      const chat = scopeThreadRef(environmentId, saved.threadId);
      if (!(await waitForThreadShell(chat)))
        throw new Error("Your lead is ready. Open it under Bots in the sidebar.");
      props.onClose();
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(chat),
      });
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "That didn't work. Try again.",
      );
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Set up a lead</DialogTitle>
        <DialogDescription>
          Tell it what you want in plain words. It splits the work into jobs, gives them to workers
          and questions ideas that could hurt you. You only see what needs your answer or your eyes.
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-col gap-1.5">
            <p className="font-medium">Which project?</p>
            <Select
              value={chosen}
              onValueChange={(value) => {
                if (value !== null) setChosen(value);
              }}
            >
              <SelectTrigger aria-label="Which project?" disabled={busy}>
                <SelectValue>
                  <span className="flex min-w-0 items-center gap-2">
                    <TitleEmoji title={project.title} className="size-5" />
                    <span className="truncate">{project.title}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {projects.map((entry) => (
                  <SelectItem key={keyOf(entry)} value={keyOf(entry)}>
                    <span className="flex min-w-0 items-center gap-2">
                      <TitleEmoji title={entry.title} className="size-5" />
                      <span className="truncate">{entry.title}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          {problem ? (
            <p role="alert" className="text-warning-foreground">
              {problem}
            </p>
          ) : (
            <p className="text-muted-foreground">
              Finished work waits on Home until you add it. The lead works without asking you before
              each step. It is told to leave your app's files alone, but nothing locks them.
            </p>
          )}
          {model === null && providers !== undefined ? (
            <p role="alert" className="text-warning-foreground">
              No AI is ready on this computer. Connect one in Settings, Providers.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={props.onClose}>
          Not now
        </Button>
        <Button
          disabled={busy || model === null || git.data === null || problem !== null}
          onClick={() => void create()}
        >
          {busy ? "Setting it up…" : "Set it up"}
        </Button>
      </DialogFooter>
    </>
  );
}
