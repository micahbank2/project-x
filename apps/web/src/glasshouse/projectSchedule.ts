import type { ScheduledTask } from "@t3tools/contracts";
import { calendarScheduleFromCron } from "@t3tools/tasks-client/automations/cronSchedule";
import type { TaskAutomationListItem } from "@t3tools/tasks-contracts/v1";

/** Something that runs by itself in a project: an automation, or a message sent to a chat. */
export interface Scheduled {
  readonly key: string;
  readonly title: string;
  readonly on: boolean;
  readonly next: number | null;
  /** The days it runs on, 0 is Sunday, and at what time. Null when the pattern is not that simple. */
  readonly weekly: { readonly days: ReadonlyArray<number>; readonly time: string } | null;
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];
const DAY_NAMES = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
];

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const at = (iso: string | null) => (iso === null ? null : Date.parse(iso));

export function fromAutomation(
  automation: Pick<TaskAutomationListItem, "id" | "name" | "status" | "schedule" | "nextRunAt">,
  zone = localZone(),
): Scheduled {
  const calendar = calendarScheduleFromCron(automation.schedule.cron);
  const days =
    calendar.mode === "daily" ? EVERY_DAY : calendar.mode === "weekly" ? calendar.weekdays : null;
  return {
    key: `automation:${automation.id}`,
    title: automation.name,
    on: automation.status === "enabled",
    next: at(automation.nextRunAt),
    weekly:
      days === null || automation.schedule.timezone !== zone ? null : { days, time: calendar.time },
  };
}

export function fromMessage(
  task: Pick<ScheduledTask, "id" | "title" | "enabled" | "schedule" | "nextRunAt">,
): Scheduled {
  const { schedule } = task;
  return {
    key: `message:${task.id}`,
    title: task.title,
    on: task.enabled,
    next: at(task.nextRunAt),
    weekly:
      schedule.type === "fixed_time"
        ? {
            days: schedule.weekdays?.length ? schedule.weekdays : EVERY_DAY,
            time: schedule.timeOfDay,
          }
        : null,
  };
}

export const clock = (time: number) =>
  new Date(time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** When it runs, in words. Null when only its next time is known. */
export function saysWhen({ weekly }: Pick<Scheduled, "weekly">): string | null {
  if (weekly === null) return null;
  const [hour = 0, minute = 0] = weekly.time.split(":").map(Number);
  const time = clock(new Date(2026, 0, 1, hour, minute).getTime());
  const is = (days: ReadonlyArray<number>) =>
    days.length === weekly.days.length && days.every((day) => weekly.days.includes(day));
  if (is(EVERY_DAY)) return `Every day at ${time}`;
  if (is(WEEKDAYS)) return `Weekdays at ${time}`;
  return `${weekly.days.map((day) => DAY_NAMES[day]).join(", ")} at ${time}`;
}

export interface Day {
  readonly start: number;
  readonly runs: ReadonlyArray<{
    readonly key: string;
    readonly title: string;
    readonly at: number;
  }>;
}

/** Today and the six days after it, with what still runs on each. */
export function weekOf(scheduled: ReadonlyArray<Scheduled>, now: number): ReadonlyArray<Day> {
  const today = new Date(now);
  return EVERY_DAY.map((offset) => {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const runs = scheduled.flatMap((entry) => {
      if (!entry.on) return [];
      const [hour = 0, minute = 0] = entry.weekly?.time.split(":").map(Number) ?? [];
      const time =
        entry.weekly === null
          ? entry.next
          : entry.weekly.days.includes(day.getDay())
            ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime()
            : null;
      return time !== null && time >= Math.max(now, day.getTime()) && time < end
        ? [{ key: entry.key, title: entry.title, at: time }]
        : [];
    });
    return { start: day.getTime(), runs: runs.toSorted((a, b) => a.at - b.at) };
  });
}

/** "Today, 9:00 AM", "Tomorrow, 9:00 AM" or "Monday, January 4, 9:00 AM". */
export function saysNext(time: number, now: number): string {
  const day = new Date(time);
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const name =
    day.toDateString() === today.toDateString()
      ? "Today"
      : day.toDateString() === tomorrow.toDateString()
        ? "Tomorrow"
        : day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  return `${name}, ${clock(time)}`;
}
