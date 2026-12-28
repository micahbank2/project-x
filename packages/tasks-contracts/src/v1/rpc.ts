import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import {
  AgentRunMessageInput,
  AgentRunMessageResult,
  AgentRunStopInput,
  TaskAgent,
  TaskAgentDeleteInput,
  TaskAgentRun,
  TaskAgentRunSearchInput,
  TaskAgentRunSearchResult,
  TaskAgentSearchInput,
  TaskAgentSearchResult,
  TaskAgentUpsertInput,
} from "./agents.ts";
import {
  AutomationDeleteInput,
  TaskAutomation,
  TaskAutomationRunSearchInput,
  TaskAutomationReorderInput,
  TaskAutomationRunSearchResult,
  TaskAutomationSearchInput,
  TaskAutomationSearchResult,
  TaskAutomationSetStatusInput,
  TaskAutomationUpsertInput,
} from "./automations.ts";
import {
  InstructionUpdates,
  InstructionUpdatesGetInput,
  InstructionUpdatesUpdateInput,
} from "./instructionUpdates.ts";
import {
  TaskPromptSettings,
  TaskPromptSettingsGetInput,
  TaskPromptSettingsUpdateInput,
  TaskPromptSettingsUpdateResult,
} from "./prompts.ts";
import {
  TaskScheduleAddInput,
  TaskScheduleCopyInput,
  TaskScheduleDeleteInput,
  TaskScheduleForTaskInput,
  TaskScheduleForTaskResult,
  TaskScheduleMoveInput,
  TaskScheduleMoveOpenInput,
  TaskScheduleProgressInput,
  TaskScheduleProgressResult,
  TaskScheduleRangeInput,
  TaskScheduleRangeResult,
  TaskScheduleSettings,
  TaskScheduleSettingsGetInput,
  TaskScheduleSettingsUpdateInput,
  TaskScheduleUpdateInput,
  TaskScheduleWriteResult,
} from "./schedule.ts";
import {
  FactoryGiveTicketInput,
  FactoryLookInput,
  FactoryLookResult,
  FactoryPickUpInput,
  FactorySaveInput,
  FactoryTicketsResult,
  PausedProjectsResult,
  PauseProjectInput,
} from "./factory.ts";
import { AppRunState, AppRunTarget } from "./appRuns.ts";
import { SiteInput, SiteKeepInput, SitePutInput, SiteState } from "./sites.ts";
import {
  JobCopyAddResult,
  JobCopyInput,
  JobCopyState,
  JobCopyWaitingResult,
  ProjectChangeFilesResult,
  ProjectChangeInput,
  ProjectChangesInput,
  ProjectChangesResult,
  ProjectChangeUndoInput,
  ProjectChangeUndoResult,
} from "./jobCopies.ts";
import {
  TaskResponse,
  TaskAppendEventInput,
  TaskArchiveInput,
  TaskArchiveResult,
  TaskCreateInput,
  TaskDeleteInput,
  TaskError,
  TaskEvent,
  TaskEventsInput,
  TaskEventsResult,
  TaskReorderInput,
  TaskReorderManyInput,
  TaskGetInput,
  TaskPageInput,
  TaskPageResult,
  TaskListSettings,
  TaskListSettingsGetInput,
  TaskListSettingsUpdateInput,
  TaskStatusCountsInput,
  TaskStatusCountsResult,
  TaskListItemsInput,
  TaskListItemsResult,
  TaskChange,
  TaskRunCountsInput,
  TaskRunCountsResult,
  TaskThreadRunCountsInput,
  TaskThreadRunCountsResult,
  TaskThreadsSeenInput,
  TaskThreadsSeenResult,
  TaskThreadTasksInput,
  TaskThreadTasksResult,
  TaskSearchInput,
  TaskSearchResult,
  TaskTagInput,
  TaskUpdateInput,
} from "./tasks.ts";

/**
 * 14: markThreadsSeen; threadRunCounts leaves out finished runs already seen.
 * 15: statusCounts, lastRun on page, list settings and listSettingsChanged.
 * 16: workflowVersion on list settings.
 * 17: instruction updates (getInstructionUpdates, updateInstructionUpdates, instructionUpdatesChanged).
 */
export const TASKS_RPC_CONTRACT_VERSION = 17 as const;
export const TASKS_RPC_NAMESPACE = "upcomputer.tasks.v1" as const;
export const TASKS_RPC_CAPABILITY_ID = "upcomputer.tasks.rpc.v1" as const;
export const TASKS_RPC_CAPABILITY = {
  id: TASKS_RPC_CAPABILITY_ID,
  version: TASKS_RPC_CONTRACT_VERSION,
} as const;

/** 5: agent archive (archivedAt, includeArchived on search, archived on upsert). */
export const TASK_AGENTS_RPC_CONTRACT_VERSION = 5 as const;
export const TASK_AGENTS_RPC_NAMESPACE = "upcomputer.task-agents.v1" as const;
export const TASK_AGENTS_RPC_CAPABILITY_ID = "upcomputer.task-agents.rpc.v1" as const;
export const TASK_AGENTS_RPC_CAPABILITY = {
  id: TASK_AGENTS_RPC_CAPABILITY_ID,
  version: TASK_AGENTS_RPC_CONTRACT_VERSION,
} as const;

/** 2: automation rank, reorder, and task counts in search results. */
export const TASK_AUTOMATIONS_RPC_CONTRACT_VERSION = 2 as const;
export const TASK_AUTOMATIONS_RPC_NAMESPACE = "upcomputer.task-automations.v1" as const;
export const TASK_AUTOMATIONS_RPC_CAPABILITY_ID = "upcomputer.task-automations.rpc.v1" as const;
export const TASK_AUTOMATIONS_RPC_CAPABILITY = {
  id: TASK_AUTOMATIONS_RPC_CAPABILITY_ID,
  version: TASK_AUTOMATIONS_RPC_CONTRACT_VERSION,
} as const;

export const TASKS_RPC_METHODS = {
  create: `${TASKS_RPC_NAMESPACE}.create`,
  search: `${TASKS_RPC_NAMESPACE}.search`,
  page: `${TASKS_RPC_NAMESPACE}.page`,
  statusCounts: `${TASKS_RPC_NAMESPACE}.statusCounts`,
  items: `${TASKS_RPC_NAMESPACE}.items`,
  runCounts: `${TASKS_RPC_NAMESPACE}.runCounts`,
  threadRunCounts: `${TASKS_RPC_NAMESPACE}.threadRunCounts`,
  markThreadsSeen: `${TASKS_RPC_NAMESPACE}.markThreadsSeen`,
  threadTasks: `${TASKS_RPC_NAMESPACE}.threadTasks`,
  subscribe: `${TASKS_RPC_NAMESPACE}.subscribe`,
  get: `${TASKS_RPC_NAMESPACE}.get`,
  update: `${TASKS_RPC_NAMESPACE}.update`,
  reorder: `${TASKS_RPC_NAMESPACE}.reorder`,
  reorderMany: `${TASKS_RPC_NAMESPACE}.reorderMany`,
  delete: `${TASKS_RPC_NAMESPACE}.delete`,
  addTag: `${TASKS_RPC_NAMESPACE}.addTag`,
  removeTag: `${TASKS_RPC_NAMESPACE}.removeTag`,
  appendEvent: `${TASKS_RPC_NAMESPACE}.appendEvent`,
  events: `${TASKS_RPC_NAMESPACE}.events`,
  archive: `${TASKS_RPC_NAMESPACE}.archive`,
  unarchive: `${TASKS_RPC_NAMESPACE}.unarchive`,
  getPromptSettings: `${TASKS_RPC_NAMESPACE}.getPromptSettings`,
  updatePromptSettings: `${TASKS_RPC_NAMESPACE}.updatePromptSettings`,
  scheduleRange: `${TASKS_RPC_NAMESPACE}.scheduleRange`,
  scheduleForTask: `${TASKS_RPC_NAMESPACE}.scheduleForTask`,
  scheduleProgress: `${TASKS_RPC_NAMESPACE}.scheduleProgress`,
  scheduleAdd: `${TASKS_RPC_NAMESPACE}.scheduleAdd`,
  scheduleUpdate: `${TASKS_RPC_NAMESPACE}.scheduleUpdate`,
  scheduleMove: `${TASKS_RPC_NAMESPACE}.scheduleMove`,
  scheduleCopy: `${TASKS_RPC_NAMESPACE}.scheduleCopy`,
  scheduleDelete: `${TASKS_RPC_NAMESPACE}.scheduleDelete`,
  scheduleMoveOpen: `${TASKS_RPC_NAMESPACE}.scheduleMoveOpen`,
  getScheduleSettings: `${TASKS_RPC_NAMESPACE}.getScheduleSettings`,
  updateScheduleSettings: `${TASKS_RPC_NAMESPACE}.updateScheduleSettings`,
  getListSettings: `${TASKS_RPC_NAMESPACE}.getListSettings`,
  updateListSettings: `${TASKS_RPC_NAMESPACE}.updateListSettings`,
  getInstructionUpdates: `${TASKS_RPC_NAMESPACE}.getInstructionUpdates`,
  updateInstructionUpdates: `${TASKS_RPC_NAMESPACE}.updateInstructionUpdates`,
} as const;

export const TASK_AGENTS_RPC_METHODS = {
  upsert: `${TASK_AGENTS_RPC_NAMESPACE}.upsert`,
  search: `${TASK_AGENTS_RPC_NAMESPACE}.search`,
  delete: `${TASK_AGENTS_RPC_NAMESPACE}.delete`,
  searchRuns: `${TASK_AGENTS_RPC_NAMESPACE}.searchRuns`,
  /** Stops an active run, as the agent_run_stop tool does. */
  stopRun: `${TASK_AGENTS_RPC_NAMESPACE}.stopRun`,
  /** Sends a message into a run's thread, as the agent_run_message tool does. */
  messageRun: `${TASK_AGENTS_RPC_NAMESPACE}.messageRun`,
  /** Tasks whose own copy of the project holds work the project does not have. */
  copiesWaiting: `${TASK_AGENTS_RPC_NAMESPACE}.copiesWaiting`,
  copyLook: `${TASK_AGENTS_RPC_NAMESPACE}.copyLook`,
  copyAdd: `${TASK_AGENTS_RPC_NAMESPACE}.copyAdd`,
  projectChanges: `${TASK_AGENTS_RPC_NAMESPACE}.projectChanges`,
  projectChangeFiles: `${TASK_AGENTS_RPC_NAMESPACE}.projectChangeFiles`,
  projectChangeUndo: `${TASK_AGENTS_RPC_NAMESPACE}.projectChangeUndo`,
  siteLook: `${TASK_AGENTS_RPC_NAMESPACE}.siteLook`,
  sitePut: `${TASK_AGENTS_RPC_NAMESPACE}.sitePut`,
  siteRemove: `${TASK_AGENTS_RPC_NAMESPACE}.siteRemove`,
  siteKeep: `${TASK_AGENTS_RPC_NAMESPACE}.siteKeep`,
  appLook: `${TASK_AGENTS_RPC_NAMESPACE}.appLook`,
  appStart: `${TASK_AGENTS_RPC_NAMESPACE}.appStart`,
  appStop: `${TASK_AGENTS_RPC_NAMESPACE}.appStop`,
  /** Projects where no job starts for now. */
  pausedProjects: `${TASK_AGENTS_RPC_NAMESPACE}.pausedProjects`,
  pauseProject: `${TASK_AGENTS_RPC_NAMESPACE}.pauseProject`,
  factoryLook: `${TASK_AGENTS_RPC_NAMESPACE}.factoryLook`,
  factorySave: `${TASK_AGENTS_RPC_NAMESPACE}.factorySave`,
  factoryTickets: `${TASK_AGENTS_RPC_NAMESPACE}.factoryTickets`,
  factoryPickUp: `${TASK_AGENTS_RPC_NAMESPACE}.factoryPickUp`,
  factoryGiveTicket: `${TASK_AGENTS_RPC_NAMESPACE}.factoryGiveTicket`,
} as const;

export const TASK_AUTOMATIONS_RPC_METHODS = {
  upsert: `${TASK_AUTOMATIONS_RPC_NAMESPACE}.upsert`,
  search: `${TASK_AUTOMATIONS_RPC_NAMESPACE}.search`,
  setStatus: `${TASK_AUTOMATIONS_RPC_NAMESPACE}.setStatus`,
  delete: `${TASK_AUTOMATIONS_RPC_NAMESPACE}.delete`,
  searchRuns: `${TASK_AUTOMATIONS_RPC_NAMESPACE}.searchRuns`,
  reorder: `${TASK_AUTOMATIONS_RPC_NAMESPACE}.reorder`,
} as const;

export const TasksCreateRpc = Rpc.make(TASKS_RPC_METHODS.create, {
  payload: TaskCreateInput,
  success: TaskResponse,
  error: TaskError,
});
export const TasksSearchRpc = Rpc.make(TASKS_RPC_METHODS.search, {
  payload: TaskSearchInput,
  success: TaskSearchResult,
  error: TaskError,
});
export const TasksPageRpc = Rpc.make(TASKS_RPC_METHODS.page, {
  payload: TaskPageInput,
  success: TaskPageResult,
  error: TaskError,
});
export const TasksStatusCountsRpc = Rpc.make(TASKS_RPC_METHODS.statusCounts, {
  payload: TaskStatusCountsInput,
  success: TaskStatusCountsResult,
  error: TaskError,
});
export const TasksItemsRpc = Rpc.make(TASKS_RPC_METHODS.items, {
  payload: TaskListItemsInput,
  success: TaskListItemsResult,
  error: TaskError,
});
export const TasksSubscribeRpc = Rpc.make(TASKS_RPC_METHODS.subscribe, {
  payload: Schema.Struct({}),
  success: TaskChange,
  error: TaskError,
  stream: true,
});
export const TasksGetRpc = Rpc.make(TASKS_RPC_METHODS.get, {
  payload: TaskGetInput,
  success: Schema.NullOr(TaskResponse),
  error: TaskError,
});
export const TasksUpdateRpc = Rpc.make(TASKS_RPC_METHODS.update, {
  payload: TaskUpdateInput,
  success: TaskResponse,
  error: TaskError,
});
export const TasksReorderRpc = Rpc.make(TASKS_RPC_METHODS.reorder, {
  payload: TaskReorderInput,
  success: TaskResponse,
  error: TaskError,
});
export const TasksReorderManyRpc = Rpc.make(TASKS_RPC_METHODS.reorderMany, {
  payload: TaskReorderManyInput,
  success: TaskSearchResult,
  error: TaskError,
});
export const TasksDeleteRpc = Rpc.make(TASKS_RPC_METHODS.delete, {
  payload: TaskDeleteInput,
  error: TaskError,
});
export const TasksAddTagRpc = Rpc.make(TASKS_RPC_METHODS.addTag, {
  payload: TaskTagInput,
  success: TaskResponse,
  error: TaskError,
});
export const TasksRemoveTagRpc = Rpc.make(TASKS_RPC_METHODS.removeTag, {
  payload: TaskTagInput,
  success: TaskResponse,
  error: TaskError,
});
export const TasksAppendEventRpc = Rpc.make(TASKS_RPC_METHODS.appendEvent, {
  payload: TaskAppendEventInput,
  success: TaskEvent,
  error: TaskError,
});
export const TasksEventsRpc = Rpc.make(TASKS_RPC_METHODS.events, {
  payload: TaskEventsInput,
  success: TaskEventsResult,
  error: TaskError,
});
export const TasksArchiveRpc = Rpc.make(TASKS_RPC_METHODS.archive, {
  payload: TaskArchiveInput,
  success: TaskArchiveResult,
  error: TaskError,
});
export const TasksUnarchiveRpc = Rpc.make(TASKS_RPC_METHODS.unarchive, {
  payload: TaskArchiveInput,
  success: TaskArchiveResult,
  error: TaskError,
});
export const TasksGetPromptSettingsRpc = Rpc.make(TASKS_RPC_METHODS.getPromptSettings, {
  payload: TaskPromptSettingsGetInput,
  success: TaskPromptSettings,
  error: TaskError,
});
export const TasksUpdatePromptSettingsRpc = Rpc.make(TASKS_RPC_METHODS.updatePromptSettings, {
  payload: TaskPromptSettingsUpdateInput,
  success: TaskPromptSettingsUpdateResult,
  error: TaskError,
});

export const TasksRunCountsRpc = Rpc.make(TASKS_RPC_METHODS.runCounts, {
  payload: TaskRunCountsInput,
  success: TaskRunCountsResult,
  error: TaskError,
});

export const TasksThreadRunCountsRpc = Rpc.make(TASKS_RPC_METHODS.threadRunCounts, {
  payload: TaskThreadRunCountsInput,
  success: TaskThreadRunCountsResult,
  error: TaskError,
});

export const TasksMarkThreadsSeenRpc = Rpc.make(TASKS_RPC_METHODS.markThreadsSeen, {
  payload: TaskThreadsSeenInput,
  success: TaskThreadsSeenResult,
  error: TaskError,
});

export const TasksThreadTasksRpc = Rpc.make(TASKS_RPC_METHODS.threadTasks, {
  payload: TaskThreadTasksInput,
  success: TaskThreadTasksResult,
  error: TaskError,
});

export const TasksScheduleRangeRpc = Rpc.make(TASKS_RPC_METHODS.scheduleRange, {
  payload: TaskScheduleRangeInput,
  success: TaskScheduleRangeResult,
  error: TaskError,
});
export const TasksScheduleForTaskRpc = Rpc.make(TASKS_RPC_METHODS.scheduleForTask, {
  payload: TaskScheduleForTaskInput,
  success: TaskScheduleForTaskResult,
  error: TaskError,
});
export const TasksScheduleProgressRpc = Rpc.make(TASKS_RPC_METHODS.scheduleProgress, {
  payload: TaskScheduleProgressInput,
  success: TaskScheduleProgressResult,
  error: TaskError,
});
export const TasksScheduleAddRpc = Rpc.make(TASKS_RPC_METHODS.scheduleAdd, {
  payload: TaskScheduleAddInput,
  success: TaskScheduleWriteResult,
  error: TaskError,
});
export const TasksScheduleUpdateRpc = Rpc.make(TASKS_RPC_METHODS.scheduleUpdate, {
  payload: TaskScheduleUpdateInput,
  success: TaskScheduleWriteResult,
  error: TaskError,
});
export const TasksScheduleMoveRpc = Rpc.make(TASKS_RPC_METHODS.scheduleMove, {
  payload: TaskScheduleMoveInput,
  success: TaskScheduleWriteResult,
  error: TaskError,
});
export const TasksScheduleCopyRpc = Rpc.make(TASKS_RPC_METHODS.scheduleCopy, {
  payload: TaskScheduleCopyInput,
  success: TaskScheduleWriteResult,
  error: TaskError,
});
export const TasksScheduleDeleteRpc = Rpc.make(TASKS_RPC_METHODS.scheduleDelete, {
  payload: TaskScheduleDeleteInput,
  success: TaskScheduleWriteResult,
  error: TaskError,
});
export const TasksScheduleMoveOpenRpc = Rpc.make(TASKS_RPC_METHODS.scheduleMoveOpen, {
  payload: TaskScheduleMoveOpenInput,
  success: TaskScheduleWriteResult,
  error: TaskError,
});

export const TasksGetScheduleSettingsRpc = Rpc.make(TASKS_RPC_METHODS.getScheduleSettings, {
  payload: TaskScheduleSettingsGetInput,
  success: TaskScheduleSettings,
  error: TaskError,
});
export const TasksUpdateScheduleSettingsRpc = Rpc.make(TASKS_RPC_METHODS.updateScheduleSettings, {
  payload: TaskScheduleSettingsUpdateInput,
  success: TaskScheduleSettings,
  error: TaskError,
});

export const TasksGetListSettingsRpc = Rpc.make(TASKS_RPC_METHODS.getListSettings, {
  payload: TaskListSettingsGetInput,
  success: TaskListSettings,
  error: TaskError,
});
export const TasksUpdateListSettingsRpc = Rpc.make(TASKS_RPC_METHODS.updateListSettings, {
  payload: TaskListSettingsUpdateInput,
  success: TaskListSettings,
  error: TaskError,
});

export const TasksGetInstructionUpdatesRpc = Rpc.make(TASKS_RPC_METHODS.getInstructionUpdates, {
  payload: InstructionUpdatesGetInput,
  success: InstructionUpdates,
  error: TaskError,
});
export const TasksUpdateInstructionUpdatesRpc = Rpc.make(
  TASKS_RPC_METHODS.updateInstructionUpdates,
  {
    payload: InstructionUpdatesUpdateInput,
    success: InstructionUpdates,
    error: TaskError,
  },
);

export const TasksRpcGroup = RpcGroup.make(
  TasksRunCountsRpc,
  TasksThreadRunCountsRpc,
  TasksMarkThreadsSeenRpc,
  TasksThreadTasksRpc,
  TasksCreateRpc,
  TasksSearchRpc,
  TasksPageRpc,
  TasksStatusCountsRpc,
  TasksItemsRpc,
  TasksSubscribeRpc,
  TasksGetRpc,
  TasksUpdateRpc,
  TasksReorderRpc,
  TasksReorderManyRpc,
  TasksDeleteRpc,
  TasksAddTagRpc,
  TasksRemoveTagRpc,
  TasksAppendEventRpc,
  TasksEventsRpc,
  TasksArchiveRpc,
  TasksUnarchiveRpc,
  TasksGetPromptSettingsRpc,
  TasksUpdatePromptSettingsRpc,
  TasksScheduleRangeRpc,
  TasksScheduleForTaskRpc,
  TasksScheduleProgressRpc,
  TasksScheduleAddRpc,
  TasksScheduleUpdateRpc,
  TasksScheduleMoveRpc,
  TasksScheduleCopyRpc,
  TasksScheduleDeleteRpc,
  TasksScheduleMoveOpenRpc,
  TasksGetScheduleSettingsRpc,
  TasksUpdateScheduleSettingsRpc,
  TasksGetListSettingsRpc,
  TasksUpdateListSettingsRpc,
  TasksGetInstructionUpdatesRpc,
  TasksUpdateInstructionUpdatesRpc,
);

export const TaskAgentsUpsertRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.upsert, {
  payload: TaskAgentUpsertInput,
  success: TaskAgent,
  error: TaskError,
});
export const TaskAgentsSearchRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.search, {
  payload: TaskAgentSearchInput,
  success: TaskAgentSearchResult,
  error: TaskError,
});
export const TaskAgentsDeleteRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.delete, {
  payload: TaskAgentDeleteInput,
  error: TaskError,
});
export const TaskAgentsSearchRunsRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.searchRuns, {
  payload: TaskAgentRunSearchInput,
  success: TaskAgentRunSearchResult,
  error: TaskError,
});

export const TaskAgentsStopRunRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.stopRun, {
  payload: AgentRunStopInput,
  success: TaskAgentRun,
  error: TaskError,
});
export const TaskAgentsMessageRunRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.messageRun, {
  payload: AgentRunMessageInput,
  success: AgentRunMessageResult,
  error: TaskError,
});

export const TaskAgentsCopiesWaitingRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.copiesWaiting, {
  payload: {},
  success: JobCopyWaitingResult,
  error: TaskError,
});
export const TaskAgentsCopyLookRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.copyLook, {
  payload: JobCopyInput,
  success: JobCopyState,
  error: TaskError,
});
export const TaskAgentsCopyAddRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.copyAdd, {
  payload: JobCopyInput,
  success: JobCopyAddResult,
  error: TaskError,
});
export const TaskAgentsProjectChangesRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.projectChanges, {
  payload: ProjectChangesInput,
  success: ProjectChangesResult,
  error: TaskError,
});
export const TaskAgentsProjectChangeFilesRpc = Rpc.make(
  TASK_AGENTS_RPC_METHODS.projectChangeFiles,
  {
    payload: ProjectChangeInput,
    success: ProjectChangeFilesResult,
    error: TaskError,
  },
);
export const TaskAgentsProjectChangeUndoRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.projectChangeUndo, {
  payload: ProjectChangeUndoInput,
  success: ProjectChangeUndoResult,
  error: TaskError,
});
export const TaskAgentsSiteLookRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.siteLook, {
  payload: SiteInput,
  success: SiteState,
  error: TaskError,
});
export const TaskAgentsSitePutRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.sitePut, {
  payload: SitePutInput,
  success: SiteState,
  error: TaskError,
});
export const TaskAgentsSiteRemoveRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.siteRemove, {
  payload: SiteInput,
  success: SiteState,
  error: TaskError,
});
export const TaskAgentsSiteKeepRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.siteKeep, {
  payload: SiteKeepInput,
  success: SiteState,
  error: TaskError,
});

export const TaskAgentsAppLookRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.appLook, {
  payload: AppRunTarget,
  success: AppRunState,
  error: TaskError,
});
export const TaskAgentsAppStartRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.appStart, {
  payload: AppRunTarget,
  success: AppRunState,
  error: TaskError,
});
export const TaskAgentsAppStopRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.appStop, {
  payload: AppRunTarget,
  success: AppRunState,
  error: TaskError,
});

export const TaskAgentsPausedProjectsRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.pausedProjects, {
  payload: {},
  success: PausedProjectsResult,
  error: TaskError,
});
export const TaskAgentsPauseProjectRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.pauseProject, {
  payload: PauseProjectInput,
  success: PausedProjectsResult,
  error: TaskError,
});
export const TaskAgentsFactoryLookRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.factoryLook, {
  payload: FactoryLookInput,
  success: FactoryLookResult,
  error: TaskError,
});
export const TaskAgentsFactorySaveRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.factorySave, {
  payload: FactorySaveInput,
  success: FactoryLookResult,
  error: TaskError,
});

export const TaskAgentsFactoryTicketsRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.factoryTickets, {
  payload: FactoryLookInput,
  success: FactoryTicketsResult,
  error: TaskError,
});
export const TaskAgentsFactoryPickUpRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.factoryPickUp, {
  payload: FactoryPickUpInput,
  success: FactoryTicketsResult,
  error: TaskError,
});
export const TaskAgentsFactoryGiveTicketRpc = Rpc.make(TASK_AGENTS_RPC_METHODS.factoryGiveTicket, {
  payload: FactoryGiveTicketInput,
  success: FactoryTicketsResult,
  error: TaskError,
});

export const TaskAgentsRpcGroup = RpcGroup.make(
  TaskAgentsUpsertRpc,
  TaskAgentsSearchRpc,
  TaskAgentsDeleteRpc,
  TaskAgentsSearchRunsRpc,
  TaskAgentsStopRunRpc,
  TaskAgentsMessageRunRpc,
  TaskAgentsCopiesWaitingRpc,
  TaskAgentsCopyLookRpc,
  TaskAgentsCopyAddRpc,
  TaskAgentsProjectChangesRpc,
  TaskAgentsProjectChangeFilesRpc,
  TaskAgentsProjectChangeUndoRpc,
  TaskAgentsSiteLookRpc,
  TaskAgentsSitePutRpc,
  TaskAgentsSiteRemoveRpc,
  TaskAgentsSiteKeepRpc,
  TaskAgentsAppLookRpc,
  TaskAgentsAppStartRpc,
  TaskAgentsAppStopRpc,
  TaskAgentsPausedProjectsRpc,
  TaskAgentsPauseProjectRpc,
  TaskAgentsFactoryLookRpc,
  TaskAgentsFactorySaveRpc,
  TaskAgentsFactoryTicketsRpc,
  TaskAgentsFactoryPickUpRpc,
  TaskAgentsFactoryGiveTicketRpc,
);

export const TaskAutomationsUpsertRpc = Rpc.make(TASK_AUTOMATIONS_RPC_METHODS.upsert, {
  payload: TaskAutomationUpsertInput,
  success: TaskAutomation,
  error: TaskError,
});
export const TaskAutomationsSearchRpc = Rpc.make(TASK_AUTOMATIONS_RPC_METHODS.search, {
  payload: TaskAutomationSearchInput,
  success: TaskAutomationSearchResult,
  error: TaskError,
});
export const TaskAutomationsSetStatusRpc = Rpc.make(TASK_AUTOMATIONS_RPC_METHODS.setStatus, {
  payload: TaskAutomationSetStatusInput,
  success: TaskAutomation,
  error: TaskError,
});
export const TaskAutomationsDeleteRpc = Rpc.make(TASK_AUTOMATIONS_RPC_METHODS.delete, {
  payload: AutomationDeleteInput,
  error: TaskError,
});
export const TaskAutomationsSearchRunsRpc = Rpc.make(TASK_AUTOMATIONS_RPC_METHODS.searchRuns, {
  payload: TaskAutomationRunSearchInput,
  success: TaskAutomationRunSearchResult,
  error: TaskError,
});
export const TaskAutomationsReorderRpc = Rpc.make(TASK_AUTOMATIONS_RPC_METHODS.reorder, {
  payload: TaskAutomationReorderInput,
  success: TaskAutomation,
  error: TaskError,
});

export const TaskAutomationsRpcGroup = RpcGroup.make(
  TaskAutomationsUpsertRpc,
  TaskAutomationsSearchRpc,
  TaskAutomationsSetStatusRpc,
  TaskAutomationsDeleteRpc,
  TaskAutomationsSearchRunsRpc,
  TaskAutomationsReorderRpc,
);
