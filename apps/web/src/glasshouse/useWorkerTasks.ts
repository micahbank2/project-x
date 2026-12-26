import type { EnvironmentId } from "@t3tools/contracts";
import {
  readTasksWebAccess,
  readTasksWebClient,
  subscribeTasksWebAccess,
} from "@t3tools/tasks-web/environment";
import { useSyncExternalStore } from "react";

import { useServerConfigs } from "../state/entities";
import { useEnvironments } from "../state/environments";
import type { EnvironmentTasks } from "./inbox";

/** Statuses Home never shows or counts. */
const LEFT_OUT = ["Done", "Cancelled", "Idea"];
/** Pages read per computer. Past that Home shows what the first tasks need. */
const MAX_PAGES = 5;
const MAX_UNLISTED = 50;
/** Workers write often; one read answers a burst. */
const SETTLE_MS = 250;

type Loaded = EnvironmentTasks | "loading" | "failed";
type Page = Awaited<ReturnType<ReturnType<typeof readTasksWebClient>["tasks"]["page"]>>;

/** One computer's open tasks, read once however many places show them. */
class WorkerTasksFeed {
  state: Loaded = "loading";
  private readonly environmentId: EnvironmentId;
  private readonly listeners = new Set<() => void>();
  private stop: (() => void) | null = null;
  private turn = 0;

  constructor(environmentId: EnvironmentId) {
    this.environmentId = environmentId;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    if (this.stop === null) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0) return;
      this.stop?.();
      this.stop = null;
    };
  }

  private start() {
    let timer: number | undefined;
    const unsubscribe = readTasksWebClient(this.environmentId).tasks.subscribe(
      (change) => {
        if (change.kind !== "sync" && change.taskIds.length === 0 && !change.listChanged) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void this.load(), SETTLE_MS);
      },
      () => this.put("failed"),
    );
    this.stop = () => {
      this.turn++;
      window.clearTimeout(timer);
      unsubscribe();
    };
    // The change stream may already be open for another view, and then says nothing on joining.
    void this.load();
  }

  private put(next: Loaded) {
    // A failed refresh keeps the last good list.
    if (next === "failed" && typeof this.state === "object") return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  /** A worker can call a job done while its work is still only in its own copy of the project. */
  private async finishedButNotAdded(listed: ReadonlyArray<Page["tasks"][number]>) {
    const client = readTasksWebClient(this.environmentId);
    const known = new Set(listed.map(({ id }) => id));
    try {
      const { taskIds } = await client.agents.copiesWaiting({});
      const missing = taskIds.filter((id) => !known.has(id)).slice(0, MAX_UNLISTED);
      const found = await Promise.all(missing.map((id) => client.tasks.get({ id })));
      return found.flatMap((task) =>
        task?.status.toLowerCase() === "done" ? [{ ...task, runCounts: [] }] : [],
      );
    } catch {
      // An older computer has no copies to ask about.
      return [];
    }
  }

  private async load() {
    const mine = ++this.turn;
    try {
      const client = readTasksWebClient(this.environmentId);
      const tasks: Array<Page["tasks"][number]> = [];
      let cursor: Page["nextCursor"] = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result: Page = await client.tasks.page({
          excludeStatuses: LEFT_OUT,
          audience: "agent",
          ...(cursor ? { cursor } : {}),
        });
        tasks.push(...result.tasks);
        cursor = result.nextCursor;
        if (cursor === null) break;
      }
      const unadded = await this.finishedButNotAdded(tasks);
      tasks.push(...unadded);
      if (mine === this.turn)
        this.put({
          environmentId: this.environmentId,
          tasks,
          unadded: new Set(unadded.map(({ id }) => id)),
        });
    } catch {
      if (mine === this.turn) this.put("failed");
    }
  }
}

const feeds = new Map<EnvironmentId, WorkerTasksFeed>();
function feedOf(environmentId: EnvironmentId): WorkerTasksFeed {
  let feed = feeds.get(environmentId);
  if (feed === undefined) {
    feed = new WorkerTasksFeed(environmentId);
    feeds.set(environmentId, feed);
  }
  return feed;
}

export interface WorkerTasks {
  readonly environments: ReadonlyArray<EnvironmentTasks>;
  readonly loading: boolean;
  readonly failed: boolean;
}

function summarize(states: ReadonlyArray<Loaded>): WorkerTasks {
  return {
    environments: states.filter((state) => typeof state === "object"),
    loading: states.includes("loading"),
    failed: states.includes("failed"),
  };
}

// The store snapshot must keep its identity until a computer's list changes.
const summaries = new Map<
  string,
  { readonly states: ReadonlyArray<Loaded>; readonly value: WorkerTasks }
>();
function snapshot(idsKey: string): WorkerTasks {
  const states = idsOf(idsKey).map((id) => feedOf(id).state);
  const known = summaries.get(idsKey);
  if (known && known.states.every((state, index) => state === states[index])) return known.value;
  const value = summarize(states);
  summaries.set(idsKey, { states, value });
  return value;
}
const idsOf = (idsKey: string) => (idsKey === "" ? [] : (idsKey.split("\n") as EnvironmentId[]));

/** The open tasks of every connected computer, kept current while mounted. */
export function useWorkerTasks(): WorkerTasks {
  const { environments } = useEnvironments();
  const serverConfigs = useServerConfigs();
  // Access is decided some time after the first read, so it is a store of its own.
  const readableKey = () =>
    environments
      .map(({ environmentId }) => environmentId)
      .filter((id) => serverConfigs.has(id) && readTasksWebAccess(id).canReadTasks)
      .toSorted()
      .join("\n");
  const idsKey = useSyncExternalStore(subscribeTasksWebAccess, readableKey, readableKey);
  const subscribe = (listener: () => void) => {
    const stops = idsOf(idsKey).map((id) => feedOf(id).subscribe(listener));
    return () => {
      for (const stop of stops) stop();
    };
  };
  const read = () => snapshot(idsKey);
  return useSyncExternalStore(subscribe, read, read);
}
