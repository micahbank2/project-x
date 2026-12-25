import { PROJECT_X_APP_NAME } from "@t3tools/shared/upcomputerIdentity";

/** The credit both licences and TRADEMARK.md ask a derived build to show. */
export const PROJECT_X_CREDIT =
  "Unofficial copy, based on Up.computer (Copyright 2026 Kirill Gurianov) and T3 Code (Copyright 2026 T3 Tools Inc.). MIT License. Not made or supported by either.";

export function isProjectXVersion(version: string | undefined): boolean {
  return /^\d+\.\d+\.\d+-projectx\.\d+$/.test(version?.trim() ?? "");
}

// Copy that would be false in a renamed build, before the plain rename.
const REWRITES: ReadonlyArray<readonly [string, string]> = [
  [
    "Anonymous usage data is turned off by the UPCOMPUTER_TELEMETRY_ENABLED environment variable.",
    "This copy sends no usage data to anyone.",
  ],
  [
    "Turned off by the UPCOMPUTER_TELEMETRY_ENABLED environment variable.",
    "Off for good. This copy sends no usage data to anyone.",
  ],
];

/** Renames the app in shown text. The credit line keeps the original's name. */
export function projectXText(text: string): string {
  return REWRITES.reduce((result, [from, to]) => result.replaceAll(from, to), text).replace(
    /(?<!based on )Up\.computer(?: \((?:Alpha|Nightly)\))?/g,
    PROJECT_X_APP_NAME,
  );
}

interface BrandPlugin {
  readonly name: string;
  renderChunk(code: string): { code: string; map: null } | null;
  transformIndexHtml(html: string): string;
}

/**
 * Renames the app in the finished bundle, so no source line changes and an update from the
 * original merges cleanly. Does nothing unless the build's version is a Project X one.
 */
export function projectXBrandPlugins(version = process.env.APP_VERSION): Array<BrandPlugin> {
  if (!isProjectXVersion(version)) return [];
  return [
    {
      name: "project-x:brand",
      renderChunk(code) {
        const renamed = projectXText(code);
        return renamed === code ? null : { code: renamed, map: null };
      },
      transformIndexHtml: projectXText,
    },
  ];
}
