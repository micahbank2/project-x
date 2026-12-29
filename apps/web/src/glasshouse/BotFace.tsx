/* oxlint-disable shadcn/no-unknown-classes -- `cbc` is the built-in characters' own CSS, which draws the signs. */
import type { BotAppearance } from "@t3tools/tasks-contracts/v1";
import { type CanvasMaterial, type MaterialImage, mountAvatar } from "open-bot-avatar/dom";
import { fluffy } from "open-bot-avatar/materials/fluffy";
import { type ReactNode, useEffect, useRef } from "react";

import {
  botStatusDetail,
  BotStatusProps,
  usePausedWhenHidden,
  useStateChanged,
} from "../components/bot-character-configurable/BotStatusProps";
import type { BotCharacterState } from "../components/bot-character-configurable/catalog";
import { ConfigurableBotCharacter } from "../components/bot-character-configurable/ConfigurableBotCharacter";
import { SettingsRow } from "../components/settings/settingsLayout";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { cn } from "../lib/utils";
import { type BotFaceLook, botFaceOf, botFaces } from "./botFaces";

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

/** The faces a bot can have. The first choice goes back to the built-in shapes. */
export function BotFacePicker(props: {
  readonly appearance: BotAppearance;
  readonly disabled: boolean;
  readonly onAppearanceChange: (appearance: BotAppearance) => void;
}) {
  const { appearance, disabled } = props;
  const picked = botFaceOf(appearance);
  const choice = (name: string, face: BotFaceLook | undefined, drawing: ReactNode) => (
    <Tooltip key={name}>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={name}
            aria-pressed={picked === face}
            disabled={disabled}
            onClick={() =>
              props.onAppearanceChange({ ...appearance, face: face?.definition.id ?? null })
            }
            className={cn(
              "flex size-12 items-center justify-center rounded-md border border-transparent outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
              picked === face && "border-border bg-accent",
            )}
          />
        }
      >
        {drawing}
      </TooltipTrigger>
      <TooltipPopup side="top">{name}</TooltipPopup>
    </Tooltip>
  );
  return (
    <SettingsRow title="Face">
      <div role="group" aria-label="Face" className="flex flex-wrap gap-1 pt-2 pb-2">
        {choice(
          "Built-in shape",
          undefined,
          <ConfigurableBotCharacter appearance={appearance} state="idle" size={32} decorative />,
        )}
        {botFaces.map((face) =>
          choice(face.name, face, <BotFace face={face} state="idle" size={36} />),
        )}
      </div>
    </SettingsRow>
  );
}
