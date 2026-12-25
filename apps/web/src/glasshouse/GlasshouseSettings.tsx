import { useState } from "react";

import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Input } from "../components/ui/input";
import licence from "../../../../LICENSE?raw";
import { setDisplayName, useDisplayName } from "./profile";

/** Settings > Home: the name the Glasshouse Home screen greets you by. */
export function GlasshouseSettings() {
  const stored = useDisplayName();
  const [draft, setDraft] = useState(stored);
  const [lastStored, setLastStored] = useState(stored);
  if (stored !== lastStored) {
    setLastStored(stored);
    setDraft(stored);
  }

  const commit = () => {
    if (draft.trim() !== stored) setDisplayName(draft);
  };

  return (
    <SettingsPageContainer>
      <SettingsSection id="glasshouse" title="Home">
        <SettingsRow
          id="glasshouse-display-name"
          title="Your name"
          description="Home greets you by this name. Saved on this device. Leave it empty to show no name."
          devicePreference
          control={
            <Input
              size="sm"
              className="w-full sm:w-48"
              value={draft}
              maxLength={40}
              placeholder="Your name"
              aria-label="Your name"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") commit();
                if (event.key === "Escape" && draft !== stored) {
                  event.preventDefault();
                  event.stopPropagation();
                  setDraft(stored);
                }
              }}
            />
          }
        />
      </SettingsSection>
      <SettingsSection id="glasshouse-credit" title="About this copy">
        <SettingsRow
          id="glasshouse-credit-text"
          title="Unofficial"
          description="Project X is an unofficial copy, based on Up.computer and T3 Code. Their makers did not make it, do not support it and are not connected to it. It sends no usage data."
        />
        <details className="px-4 py-3 text-sm">
          <summary className="cursor-pointer">Licence and copyright</summary>
          <pre className="mt-3 text-xs whitespace-pre-wrap text-muted-foreground">{licence}</pre>
        </details>
      </SettingsSection>
    </SettingsPageContainer>
  );
}
