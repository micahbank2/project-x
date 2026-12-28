import { describe, expect, it } from "vite-plus/test";

import { readPlan } from "./plan";

describe("a plan from a chat", () => {
  it("shows the part for people when the agent wrote one", () => {
    const plan =
      "# Booking\n\n## In plain words\nYou get a form.\n\n### Decide\nWhich days?\n\n## Steps\n1. Add `api.ts`";
    expect(readPlan(plan).plain).toBe("You get a form.\n\n### Decide\nWhich days?");
  });

  it("starts with what comes before the technical parts otherwise", () => {
    expect(readPlan("# Booking\n\nA form for walks.\n\n## Files\n- `api.ts`")).toEqual({
      plain: null,
      start: "A form for walks.",
    });
    expect(readPlan("# Booking\n## Files\n- `api.ts`").start).toBe("## Files\n- `api.ts`");
  });
});
