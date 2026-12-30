import { defaultBotAppearance, TaskAgentId } from "@t3tools/tasks-contracts/v1";
import { validateAvatar } from "open-bot-avatar";
import { describe, expect, it } from "vite-plus/test";

import { botStarters, startWith } from "./botStarters";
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
