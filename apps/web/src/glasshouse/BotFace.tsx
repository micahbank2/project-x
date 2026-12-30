/* oxlint-disable shadcn/no-unknown-classes -- `cbc` is the built-in characters' own CSS, which draws the signs. */
import type { BotAppearance } from "@t3tools/tasks-contracts/v1";
import { type CanvasMaterial, type MaterialImage, mountAvatar } from "open-bot-avatar/dom";
import { fluffy } from "open-bot-avatar/materials/fluffy";
import { useEffect, useRef } from "react";

import {
  botStatusDetail,
  BotStatusProps,
  usePausedWhenHidden,
  useStateChanged,
} from "../components/bot-character-configurable/BotStatusProps";
import type { BotCharacterState } from "../components/bot-character-configurable/catalog";
import { SettingsRow } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { cn } from "../lib/utils";
import { type BotFaceLook, botFaceOf, botFaces } from "./botFaces";
import { type BotStarter, botStarters, newerStarter } from "./botStarters";

const CHOICE =
  "border border-transparent outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

const MAX_DRAWN = 100;
const drawn = new Map<string, MaterialImage>();

/** Fur that is drawn once for each face and size. Without a graphics card one drawing takes 0.1 s. */
const stillFur: CanvasMaterial = {
  ...fluffy,
  id: "still-fur",
  render: (shape, view, look, scale) => {
    // Each face has a color of its own, and a still face has one pose.
    const key = `${look.color}:${scale}`;
    const kept = drawn.get(key);
    if (kept) return kept;
    const image = fluffy.render(shape, view, look, scale);
    const canvas = document.createElement("canvas");
    const copy = canvas.getContext("2d");
    if (image === null || copy === null) return image;
    const { x, y, size } = image;
    canvas.width = canvas.height = size;
    copy.drawImage(image.canvas, x, y, size, size, 0, 0, size, size);
    const still = { ...image, canvas, x: 0, y: 0 };
    if (drawn.size >= MAX_DRAWN) drawn.clear();
    drawn.set(key, still);
    return still;
  },
};

/** A still fluffy face. The signs that show what the bot does are the built-in characters' own. */
export function BotFace(props: {
  readonly face: BotFaceLook;
  readonly state: BotCharacterState;
  readonly size: number;
}) {
  const { face, state, size } = props;
  const host = useRef<HTMLSpanElement>(null);
  const signs = usePausedWhenHidden();
  const changed = useStateChanged(state);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the drawing package owns what is inside the host
  useEffect(() => {
    if (host.current === null) return;
    const avatar = mountAvatar(host.current, {
      definition: face.definition,
      color: face.color,
      material: stillFur,
      still: true,
      label: "",
    });
    return () => avatar.destroy();
  }, [face]);
  return (
    <span
      aria-hidden
      data-face={face.definition.id}
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
    >
      <span ref={host} className={cn("size-full", state === "limited" && "scale-85")} />
      {state === "idle" ? null : (
        <svg
          ref={signs}
          className="cbc absolute inset-0 size-full"
          viewBox={state === "limited" ? "0 0 128 128" : "0 10 128 128"}
          data-state={state}
          data-changed={changed ? "" : undefined}
          data-detail={botStatusDetail(size)}
          focusable="false"
        >
          <BotStatusProps hand={{ fill: face.color, shade: face.color }} />
        </svg>
      )}
    </span>
  );
}

/** The faces a saved bot can have. A new face changes nothing else about the bot. */
export function BotFacePicker(props: {
  readonly appearance: BotAppearance;
  readonly disabled: boolean;
  readonly onAppearanceChange: (appearance: BotAppearance) => void;
}) {
  const { appearance, disabled } = props;
  const picked = botFaceOf(appearance);
  return (
    <SettingsRow title="Face">
      <div role="group" aria-label="Face" className="flex flex-wrap gap-1 pt-2 pb-2">
        {botFaces.map((face) => (
          <Tooltip key={face.definition.id}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={face.name}
                  aria-pressed={picked === face}
                  disabled={disabled}
                  onClick={() =>
                    props.onAppearanceChange({ ...appearance, face: face.definition.id })
                  }
                  className={cn(
                    "flex size-12 items-center justify-center rounded-md",
                    CHOICE,
                    picked === face && "border-border bg-accent",
                  )}
                />
              }
            >
              <BotFace face={face} state="idle" size={36} />
            </TooltipTrigger>
            <TooltipPopup side="top">{face.name}</TooltipPopup>
          </Tooltip>
        ))}
      </div>
    </SettingsRow>
  );
}

/** What a new bot starts as: a face, a name and instructions in one press. */
export function BotStarterPicker(props: {
  readonly appearance: BotAppearance;
  readonly disabled: boolean;
  readonly onStart: (starter: BotStarter) => void;
}) {
  return (
    <SettingsRow
      title="Start with"
      description="Fills in the name, the instructions and the permissions. You can change them all."
    >
      <div
        role="group"
        aria-label="Start with"
        className="grid gap-2 pt-3 pb-2 sm:grid-cols-2 lg:grid-cols-3"
      >
        {botStarters.map((starter: BotStarter) => {
          const face = botFaceOf(starter.look);
          const picked = props.appearance.face === starter.look.face;
          return (
            <button
              key={starter.look.face}
              type="button"
              aria-pressed={picked}
              disabled={props.disabled}
              onClick={() => props.onStart(starter)}
              className={cn(
                "flex items-center gap-3 rounded-lg p-2.5 text-start",
                CHOICE,
                picked ? "border-foreground/40 bg-accent" : "border-border",
              )}
            >
              {face ? <BotFace face={face} state="idle" size={36} /> : null}
              <span className="min-w-0">
                <span className="block text-sm font-medium">{starter.title ?? starter.name}</span>
                <span className="block text-xs text-muted-foreground">{starter.summary}</span>
              </span>
            </button>
          );
        })}
      </div>
    </SettingsRow>
  );
}

/** Offers a name that tells this bot apart from the others. */
export function BotClearerName(props: {
  readonly name: string;
  readonly clearer: string | undefined;
  readonly disabled: boolean;
  readonly onRename: (name: string) => void;
}) {
  const { clearer } = props;
  if (clearer === undefined) return null;
  return (
    <SettingsRow
      title="A clearer name"
      description={`"${props.name.trim()}" is easy to mix up with another bot.`}
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={props.disabled}
          onClick={() => props.onRename(clearer)}
        >
          {`Name it "${clearer}"`}
        </Button>
      }
    />
  );
}

/** Offers a saved bot the newer instructions, only while nobody changed the old ones. */
export function BotUpdate(props: {
  readonly instructions: string;
  readonly disabled: boolean;
  readonly onUpdate: (starter: BotStarter) => void;
}) {
  const starter = newerStarter(props.instructions);
  if (starter === undefined) return null;
  return (
    <SettingsRow
      title={`${starter.name} has better instructions now`}
      description={
        starter.permissions === "approval-required"
          ? "This bot still has the old ones. The new ones also make it ask before it changes a file."
          : "This bot still has the old ones."
      }
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={props.disabled}
          onClick={() => props.onUpdate(starter)}
        >
          Use the new ones
        </Button>
      }
    />
  );
}
