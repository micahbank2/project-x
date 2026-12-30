import { describe, expect, it } from "vite-plus/test";

import { botNameFor, clearerName, nameInProject } from "./botNames";

describe("bot names", () => {
  it("gives every new bot a name of its own", () => {
    expect(botNameFor("Designer", "micah calc", [])).toBe("Designer - micah calc");
    expect(botNameFor("Designer", "micah calc", ["designer - Micah Calc"])).toBe(
      "Designer - micah calc 2",
    );
    expect(botNameFor("Designer", null, ["Designer", "Designer 2"])).toBe("Designer 3");
    expect(botNameFor("", "micah calc", [])).toBe("");
  });

  it("follows the project, and never changes a typed name", () => {
    expect(nameInProject("Designer", null, "shop", [])).toBe("Designer - shop");
    expect(nameInProject("Designer - shop 2", "shop", "calc", [])).toBe("Designer - calc");
    expect(nameInProject("Designer - shop", "shop", null, [])).toBe("Designer");
    expect(nameInProject("Pixel", "shop", "calc", [])).toBe("Pixel");
    expect(nameInProject("Designer - my own", "shop", "calc", [])).toBe("Designer - my own");
  });

  it("offers a clearer name only when one is needed", () => {
    expect(clearerName("Designer", "calc", ["Designer"])).toBe("Designer - calc");
    expect(clearerName("Designer", "calc", [])).toBe("Designer - calc");
    expect(clearerName("Designer", null, ["Designer"])).toBe("Designer 2");
    expect(clearerName("Pixel", "calc", ["pixel"])).toBe("Pixel - calc");
    expect(clearerName("Pixel - calc", "calc", ["Pixel - calc"])).toBe("Pixel - calc 2");
    expect(clearerName("Designer", null, [])).toBeUndefined();
    expect(clearerName("Designer - calc", "calc", [])).toBeUndefined();
    expect(clearerName("Pixel", "calc", [])).toBeUndefined();
  });
});
