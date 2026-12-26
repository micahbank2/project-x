import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type { TaskAgent, TaskAgentRun, TaskPageResult } from "@t3tools/tasks-contracts/v1";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { useEffect, useState } from "react";

import type { EnvironmentTasks } from "./inbox";

const RUNS_READ = 200;

interface FactoryFacts {
  readonly workers: ReadonlyArray<TaskAgent>;
  readonly runs: ReadonlyArray<TaskAgentRun>;
  readonly done: TaskPageResult["tasks"];
  /** Null when this computer cannot pause work. */
  readonly paused: boolean | null;
  /** Whether this computer can have a checker and a tester. */
  readonly canSetUp: boolean;
}

const NOTHING: FactoryFacts = { workers: [], runs: [], done: [], paused: null, canSetUp: false };

/**
 * Who works on a project, what they finished and whether it is paused. Reads again whenever
 * `jobs` does, which is after each change on that computer.
 */
export function useFactoryFacts(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  jobs: EnvironmentTasks | undefined,
) {
  const key = `${environmentId}:${projectId}`;
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly facts: FactoryFacts }>();
  const [failed, setFailed] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the project's computer again after each change there
  useEffect(() => {
    if (jobs === undefined) return;
    let stale = false;
    const client = readTasksWebClient(environmentId);
    void Promise.all([
      client.agents.search({ limit: 200 }),
      client.agents.searchRuns({ limit: RUNS_READ }),
      client.tasks.page({
        projectId,
        status: "Done",
        audience: "agent",
        limit: RUNS_READ,
        omitText: true,
      }),
      // An older computer has no pause.
      client.agents.pausedProjects({}).catch(() => null),
      client.agents.factoryLook({ projectId }).then(
        () => true,
        () => false,
      ),
    ]).then(
      ([{ agents }, { runs }, { tasks }, paused, canSetUp]) => {
        if (stale) return;
        setFailed(false);
        setLoaded({
          key,
          facts: {
            workers: agents,
            runs,
            done: tasks,
            paused: paused === null ? null : paused.projectIds.includes(projectId),
            canSetUp,
          },
        });
      },
      () => {
        if (!stale) setFailed(true);
      },
    );
    return () => {
      stale = true;
    };
  }, [environmentId, projectId, key, jobs]);

  return {
    facts: loaded?.key === key ? loaded.facts : NOTHING,
    failed,
    canPause: readTasksWebAccess(environmentId).canMutateAgents,
    setPaused: async (paused: boolean) => {
      const { projectIds } = await readTasksWebClient(environmentId).agents.pauseProject({
        projectId,
        paused,
      });
      setLoaded(
        (before) =>
          before && {
            ...before,
            facts: { ...before.facts, paused: projectIds.includes(projectId) },
          },
      );
    },
  };
}
