import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { useQuietAddOns } from "./quietAddOns";
import licence from "../../../../LICENSE?raw";

/** Settings, About this copy: who made the original, and the licence that must travel with it. */
export function AboutSettings() {
  const [quietAddOns, setQuietAddOns] = useQuietAddOns();
  return (
    <SettingsPageContainer>
      <SettingsSection id="glasshouse-credit" title="About this copy">
        <SettingsRow
          id="glasshouse-credit-text"
          title="Unofficial"
          description="Project X is an unofficial copy, based on Up.computer and T3 Code. Their makers did not make it, do not support it and are not connected to it. It sends no usage data."
        />
        {quietAddOns.length === 0 ? null : (
          <SettingsRow
            id="glasshouse-quiet-add-ons"
            title="Hidden add-on notices"
            description={`You closed the "not available" notice for: ${quietAddOns.join(", ")}.`}
            control={
              <Button size="xs" variant="outline" onClick={() => setQuietAddOns([])}>
                Show them again
              </Button>
            }
          />
        )}
        <details className="px-4 py-3 text-sm">
          <summary className="cursor-pointer">Licence and copyright</summary>
          <pre className="mt-3 text-xs whitespace-pre-wrap text-muted-foreground">{licence}</pre>
        </details>
      </SettingsSection>
    </SettingsPageContainer>
  );
}
