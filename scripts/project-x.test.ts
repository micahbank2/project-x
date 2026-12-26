// oxlint-disable-next-line effecttsgo/node-builtin-import -- only looks at committed files.
import * as NodeFS from "node:fs";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { UPCOMPUTER_PRODUCT_FLAGS } from "@t3tools/shared/productFlags";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  createBuildConfig,
  resolveDesktopBuildIconAssets,
  resolveDesktopWebAssetBrand,
  usesLocalMacSigning,
} from "./build-desktop-artifact.ts";
import { resolveWebIconOverrides } from "./lib/brand-assets.ts";
import {
  isProjectXVersion,
  PROJECT_X_CREDIT,
  projectXBrandPlugins,
  projectXText,
} from "./lib/project-x-brand.ts";

const VERSION = "0.0.44-projectx.1";

it.layer(NodeServices.layer)("Project X build", (it) => {
  it.effect("a Mac build has its own identity, no update feed, and the credit and licence", () =>
    Effect.gen(function* () {
      const config = yield* createBuildConfig(
        "mac",
        "dir",
        VERSION,
        false,
        false,
        undefined,
        undefined,
        false,
        "arm64",
      );
      assert.equal(config.appId, "local.projectx.desktop");
      assert.equal(config.productName, "Project X");
      assert.isNull(config.publish);
      assert.equal(config.copyright, PROJECT_X_CREDIT);
      assert.deepInclude(config.extraResources, {
        from: "apps/desktop/prod-resources/LICENSE",
        to: "LICENSE",
      });
      const protocols = (config.mac as { protocols: Array<{ schemes: Array<string> }> }).protocols;
      assert.notInclude(
        protocols.flatMap((protocol) => protocol.schemes),
        "upcomputer",
      );
      // A keychain lookup could stop the install with a password prompt.
      assert.isFalse(usesLocalMacSigning({ platform: "mac", signed: false, version: VERSION }));
    }),
  );
});

it("uses its own icons, which exist", () => {
  const files = [
    ...Object.values(resolveDesktopBuildIconAssets(VERSION)),
    ...resolveWebIconOverrides(resolveDesktopWebAssetBrand(VERSION), "out").map(
      (icon) => icon.sourceRelativePath,
    ),
  ];
  for (const file of files) {
    assert.match(file, /^assets\/project-x\//);
    assert.isTrue(NodeFS.existsSync(new URL(`../${file}`, import.meta.url)), file);
  }
});

it("renames the app in shown text but keeps the credit and web addresses", () => {
  assert.equal(projectXText("Up.computer (Alpha) splash"), "Project X splash");
  assert.equal(projectXText("Restart Up.computer's server"), "Restart Project X's server");
  assert.equal(projectXText("https://up.computer/download/"), "https://up.computer/download/");
  assert.equal(projectXText(PROJECT_X_CREDIT), PROJECT_X_CREDIT);
});

// A merge from the original can turn one of these back on without a clash.
it("still hides what belongs to the original app", () => {
  const { cliCommand, mobileApp, usageDataNotice } = UPCOMPUTER_PRODUCT_FLAGS;
  assert.deepEqual(
    { cliCommand, mobileApp, usageDataNotice },
    { cliCommand: false, mobileApp: false, usageDataNotice: false },
  );
});

it("leaves every other build alone", () => {
  assert.isTrue(isProjectXVersion(VERSION));
  for (const version of [
    undefined,
    "",
    "0.0.44",
    "0.0.44-localtest.1",
    "0.0.44-nightly.20261225.1",
  ])
    assert.deepEqual(projectXBrandPlugins(version), []);
});

it("has no code files that a Mac takes for the same file", () => {
  // Macs ignore capitals, and an import leaves out the ending: ./Card finds card.ts before Card.tsx.
  const names = NodeFS.readdirSync(new URL("../apps/web/src/glasshouse", import.meta.url)).map(
    (name) => name.replace(/\.tsx?$/, "").toLowerCase(),
  );
  assert.lengthOf(names, new Set(names).size);
});
