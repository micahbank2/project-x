import { defaultBotAppearance, TaskAgentId } from "@t3tools/tasks-contracts/v1";
import { validateAvatar } from "open-bot-avatar";
import { describe, expect, it } from "vite-plus/test";

import { botStarters, newerStarter, permissionsWith, startWith } from "./botStarters";
import { botFaceOf, botFaces, FRIDAY_LOOK, hasDefaultLook, WORKER_LOOKS } from "./botFaces";

describe("bot faces", () => {
  it("draws each face, and none for an older bot or a name it does not know", () => {
    for (const { definition } of botFaces) expect(validateAvatar(definition).ok).toBe(true);
    // A drawing is kept by its color.
    expect(new Set(botFaces.map(({ color }) => color)).size).toBe(botFaces.length);
    const starterLooks = botStarters.map(({ look }) => look);
    for (const look of [FRIDAY_LOOK, ...Object.values(WORKER_LOOKS), ...starterLooks])
      expect(botFaceOf(look)).toBeDefined();
    const older = defaultBotAppearance("bot:older");
    for (const look of [null, undefined, older, { ...older, face: "from-a-newer-app" }])
      expect(botFaceOf(look)).toBeUndefined();
  });

  it("fills in a new bot, and keeps what a person typed", () => {
    const [first, second] = botStarters;
    for (const field of ["name", "instructions"] as const) {
      expect(startWith(field, first[field], second)).toBe(second[field]);
      expect(startWith(field, " ", second)).toBe(second[field]);
      expect(startWith(field, "My own words", second)).toBe("My own words");
    }
  });

  it("asks before changes, until the person picks other permissions", () => {
    const [idea, scout] = botStarters;
    const blank = botStarters[8];
    expect(idea.permissions).toBe("approval-required");
    expect(permissionsWith(idea.permissions, idea.look, blank)).toBe(blank.permissions);
    expect(permissionsWith(blank.permissions, blank.look, scout)).toBe("approval-required");
    expect(permissionsWith("auto-accept-edits", idea.look, blank)).toBe("auto-accept-edits");
  });

  it("offers newer instructions only for old ones that nobody changed", () => {
    const old = `You are the Idea Bot. You come up with ideas the person would not think of alone.

- Before you suggest an idea, search for what already exists. If something good exists, say so first and give the link.
- Skip the obvious ideas. Give three at most, and say which one you would pick.
- For each idea: what it is in one sentence, who wants it, and its weakest point.
- Do not agree just to be nice. If the person's own idea has a hole, name it first.
- Do not build anything or change files.

Write short, in plain words. Remember what the person liked and turned down, and why.`;
    expect(newerStarter(old)?.name).toBe("Idea Bot");
    expect(newerStarter(`${old} And be funny.`)).toBeUndefined();
    for (const { instructions } of botStarters) expect(newerStarter(instructions)).toBeUndefined();
  });

  it("takes a look for the default only when nobody chose one", () => {
    const agent = { id: TaskAgentId.make("bot:lead") };
    const appearance = defaultBotAppearance(agent.id);
    expect(hasDefaultLook({ agent, appearance })).toBe(true);
    expect(hasDefaultLook({ agent, appearance: null })).toBe(true);
    for (const chosen of [
      { ...appearance, shape: "star" as const },
      { ...appearance, accessory: "chef" as const },
      { ...appearance, face: null },
      { ...appearance, face: "bell" },
    ])
      expect(hasDefaultLook({ agent, appearance: chosen })).toBe(false);
  });
});
