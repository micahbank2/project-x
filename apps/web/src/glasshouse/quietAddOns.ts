import type { OrchestrationV2ProviderMcpStatus } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../hooks/useLocalStorage";

const NONE: ReadonlyArray<string> = [];
const namesSchema = Schema.Array(Schema.String);

/** Add-ons whose "not available" notice the person closed. It stays closed in every chat. */
export const useQuietAddOns = () =>
  useLocalStorage("project-x.quiet-add-ons.v1", NONE, namesSchema);

/** The same status without the add-ons that the person closed the notice for. */
export function withoutQuiet(
  status: OrchestrationV2ProviderMcpStatus | null,
  quiet: ReadonlyArray<string>,
): OrchestrationV2ProviderMcpStatus | null {
  if (status === null) return null;
  return {
    ...status,
    failedUserServers: status.failedUserServers.filter((name) => !quiet.includes(name)),
  };
}
