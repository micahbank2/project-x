import { describe, expect, it } from "vite-plus/test";

import { withoutQuiet } from "./quietAddOns";

describe("quiet add-ons", () => {
  it("names only the add-ons whose notice was not closed, and keeps the rest of the status", () => {
    const status = {
      t3: { outcome: "timeout" as const },
      userServerCount: 3,
      failedUserServers: ["Resy", "Notes"],
    };
    expect(withoutQuiet(status, ["Resy"])).toEqual({ ...status, failedUserServers: ["Notes"] });
    expect(withoutQuiet(null, ["Resy"])).toBeNull();
  });
});
