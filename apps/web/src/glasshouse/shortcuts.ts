import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { resolveAdjacentThreadId, threadShortcutContext } from "../components/Sidebar.logic";
import {
  resolveShortcutCommand,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "../keybindings";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { blockConfirmationShortcut, isInsideKeybindingCapture } from "../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "../state/server";
import { threadKey } from "./model";

/**
 * Next thread, previous thread and ⌘1–9, in the order the Glasshouse sidebar lists threads.
 * The same handling the stock sidebar uses, so the user's keybindings and their guards still apply.
 */
export function useThreadShortcuts(input: {
  readonly orderedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadRef: ScopedThreadRef | null;
  readonly openThread: (thread: EnvironmentThreadShell) => void;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { orderedThreads, routeThreadRef, openThread } = input;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for thread shortcuts over the current sidebar order
  useEffect(() => {
    const keys = orderedThreads.map(threadKey);
    const byKey = new Map(orderedThreads.map((thread) => [threadKey(thread), thread]));
    const currentKey = routeThreadRef
      ? `${routeThreadRef.environmentId}:${routeThreadRef.threadId}`
      : null;

    const onKeyDown = (event: KeyboardEvent, capture: boolean) => {
      if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
        return;
      }
      if (isInsideKeybindingCapture(event.target)) return;
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        matchCommand: (candidate) =>
          capture
            ? threadTraversalDirectionFromCommand(candidate) !== null
            : threadJumpIndexFromCommand(candidate) !== null,
        readContext: () => threadShortcutContext(routeThreadRef),
      });
      // Traversal runs before a focused editor can consume the key; jumps wait for the bubble phase.
      const direction = capture ? threadTraversalDirectionFromCommand(command) : null;
      const jumpIndex = capture ? null : threadJumpIndexFromCommand(command ?? "");
      if (direction === null && jumpIndex === null) return;
      if (blockConfirmationShortcut(event)) return;
      const targetKey =
        direction !== null
          ? resolveAdjacentThreadId({
              threadIds: keys,
              currentThreadId: currentKey !== null && keys.includes(currentKey) ? currentKey : null,
              direction,
            })
          : (keys[jumpIndex!] ?? null);
      const target = targetKey ? byKey.get(targetKey) : undefined;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      openThread(target);
    };
    const onCapture = (event: KeyboardEvent) => onKeyDown(event, true);
    const onBubble = (event: KeyboardEvent) => onKeyDown(event, false);
    window.addEventListener("keydown", onCapture, true);
    window.addEventListener("keydown", onBubble);
    return () => {
      window.removeEventListener("keydown", onCapture, true);
      window.removeEventListener("keydown", onBubble);
    };
  }, [keybindings, orderedThreads, routeThreadRef, openThread]);
}
