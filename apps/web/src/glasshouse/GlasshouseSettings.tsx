import { useState } from "react";

import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Input } from "../components/ui/input";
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
    </SettingsPageContainer>
  );
}
