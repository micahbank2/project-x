import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ScheduledTask } from "@t3tools/contracts";
import type { TaskAutomationListItem } from "@t3tools/tasks-contracts/v1";
import { readTasksWebClient } from "@t3tools/tasks-web/environment";
import { useEffect, useState } from "react";

import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";

const NONE: ReadonlyArray<ScheduledTask> = [];

/** What runs by itself in a project: its automations, and messages sent to chats on a schedule. */
export function useProjectSchedule({ environmentId, id: projectId }: EnvironmentProject) {
  const live = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const [automations, setAutomations] = useState<ReadonlyArray<TaskAutomationListItem> | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const read = () =>
    readTasksWebClient(environmentId)
      .automations.search({ projectId, limit: 200 })
      .then(
        (result) => {
          setFailed(false);
          setAutomations(result.automations);
        },
        () => setFailed(true),
      );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the project's automations from its computer
  useEffect(() => {
    let stale = false;
    readTasksWebClient(environmentId)
      .automations.search({ projectId, limit: 200 })
      .then(
        (result) => !stale && setAutomations(result.automations),
        () => !stale && setFailed(true),
      );
    return () => {
      stale = true;
    };
  }, [environmentId, projectId]);
  return {
    automations,
    messages: live.data?.tasks.filter((task) => task.projectId === projectId) ?? NONE,
    failed,
    turn: async (automation: TaskAutomationListItem, on: boolean) => {
      await readTasksWebClient(environmentId).automations.setStatus({
        id: automation.id,
        status: on ? "enabled" : "disabled",
      });
      await read();
    },
  };
}
