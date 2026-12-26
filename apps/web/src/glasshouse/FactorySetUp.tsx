import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ModelSelection } from "@t3tools/contracts";
import type { BotAppearance, FactoryPath, FactorySetup } from "@t3tools/tasks-contracts/v1";
import { BotAvatar } from "@t3tools/tasks-web/botData";
import { readTasksWebAccess, readTasksWebClient } from "@t3tools/tasks-web/environment";
import { ArrowRightIcon, CheckIcon, HandIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { ProviderModelPicker } from "../components/chat/ProviderModelPicker";
import { getDisplayModelName } from "../components/chat/providerIconUtils";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { usePrimarySettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { getAppModelOptionsForInstance } from "../modelSelection";
import {
  deriveProviderInstanceEntries,
  resolveDefaultProviderModelSelection,
} from "../providerInstances";
import { useEnvironmentProviders } from "../state/environments";
import { FactoryFrame } from "./FactoryFrame";
import { PanelEdge, usePanelWidth } from "./PanelEdge";

type Role = "planner" | "builder" | "checker" | "tester";
type Added = "checker" | "tester";

const NO_PROVIDERS: Parameters<typeof deriveProviderInstanceEntries>[0] = [];
const LIST_OF = { checker: "check", tester: "test" } as const;

const ROLES: Readonly<Record<Role, { name: string; what: string; look: BotAppearance }>> = {
  planner: {
    name: "Lead",
    what: "Writes the steps in plain words and asks you before anyone builds.",
    look: { shape: "cloud", color: "orange", accessory: "none" },
  },
  builder: {
    name: "Builder",
    what: "Makes the change, in a copy of your app.",
    look: { shape: "squircle", color: "blue", accessory: "none" },
  },
  checker: {
    name: "Checker",
    what: "Reads what the builder made, looks for mistakes, and sends it back when it finds one.",
    look: { shape: "triangle", color: "coral", accessory: "none" },
  },
  tester: {
    name: "Tester",
    what: "Opens the result and uses it like a person would, on a computer and on a phone.",
    look: { shape: "drop", color: "teal", accessory: "none" },
  },
};

const PATHS: ReadonlyArray<{ path: FactoryPath; title: string; examples: string }> = [
  { path: "small", title: "Small fixes", examples: "A typo, a color, a new photo." },
  { path: "everyday", title: "Everyday jobs", examples: "A new page or a new button." },
  {
    path: "careful",
    title: "Careful jobs",
    examples: "Anything with money, passwords or people's private info.",
  },
];

/** What a project without a setup is offered. Nothing of it runs before the person saves. */
const suggested = (model: ModelSelection): FactorySetup => ({
  check: ["small", "everyday", "careful"],
  test: ["everyday", "careful"],
  models: { builder: null, checker: model, tester: model },
});

/** Who works on each kind of job, in which order, and which AI each one uses. */
export function FactorySetUp(props: {
  readonly project: EnvironmentProject;
  readonly title: ReactNode;
  readonly onClose: () => void;
}) {
  const { environmentId, id: projectId, defaultModelSelection } = props.project;
  const settings = usePrimarySettings();
  const providers = useEnvironmentProviders().get(environmentId) ?? NO_PROVIDERS;
  const entries = deriveProviderInstanceEntries(providers);
  const models = new Map(
    entries.map((entry) => [entry.instanceId, getAppModelOptionsForInstance(settings, entry)]),
  );
  const fallback = defaultModelSelection ?? resolveDefaultProviderModelSelection(providers, null);
  const canSave = readTasksWebAccess(environmentId).canMutateAgents;
  // Undefined until the project's computer answered, null when it has none.
  const [saved, setSaved] = useState<FactorySetup | null>();
  const [changed, setChanged] = useState<FactorySetup | null>(null);
  const [role, setRole] = useState<Role>("builder");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = usePanelWidth("factory.setup");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the setup from the project's computer
  useEffect(() => {
    let stale = false;
    readTasksWebClient(environmentId)
      .agents.factoryLook({ projectId })
      .then(
        ({ setup }) => !stale && setSaved(setup),
        () => !stale && setError("This didn't load. Go back and open it again."),
      );
    return () => {
      stale = true;
    };
  }, [environmentId, projectId]);

  const setup = changed ?? saved ?? (fallback ? suggested(fallback) : null);
  const modelName = (selection: ModelSelection) => {
    const entry = entries.find(({ instanceId }) => instanceId === selection.instanceId);
    const model = entry?.models.find(({ slug }) => slug === selection.model);
    return model ? getDisplayModelName(model) : selection.model;
  };
  const save = async () => {
    if (setup === null) return;
    setSaving(true);
    setError(null);
    try {
      await readTasksWebClient(environmentId).agents.factorySave({ projectId, setup });
      props.onClose();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "That didn't save. Try again.",
      );
      setSaving(false);
    }
  };

  const header = (
    <>
      <div className="min-w-0 flex-1">
        <div className="hidden items-center gap-2 md:flex">{props.title}</div>
      </div>
      <Button size="sm" variant="ghost-muted" className="shrink-0" onClick={props.onClose}>
        {changed ? "Back without saving" : "Back to the work"}
      </Button>
      <Button
        size="sm"
        className="shrink-0"
        disabled={
          !canSave ||
          saving ||
          setup === null ||
          saved === undefined ||
          (saved !== null && !changed)
        }
        onClick={() => void save()}
      >
        {saving ? "Saving…" : saved === null ? "Turn it on" : "Save"}
      </Button>
    </>
  );
  if (setup === null || saved === undefined)
    return (
      <FactoryFrame header={header}>
        <p role={error ? "alert" : "status"} className="p-6 text-sm text-muted-foreground">
          {error ??
            (saved === undefined
              ? "Loading how work gets done…"
              : "No AI is ready on this computer. Connect one in Settings, Providers.")}
        </p>
      </FactoryFrame>
    );

  const change = (next: Partial<FactorySetup>) => setChanged({ ...setup, ...next });
  const has = (path: FactoryPath, added: Added) => setup[LIST_OF[added]].includes(path);
  const toggle = (path: FactoryPath, added: Added) => {
    const list = setup[LIST_OF[added]];
    change({
      [LIST_OF[added]]: list.includes(path)
        ? list.filter((entry) => entry !== path)
        : [...list, path],
    });
    setRole(added);
  };
  const shown = role === "planner" ? null : role;
  const model = shown === null ? null : setup.models[shown];
  const builderNote = "The lead picks one";

  const chip = (who: Role) => (
    <button
      type="button"
      aria-pressed={role === who}
      onClick={() => setRole(who)}
      className={cn(
        "flex h-12 cursor-pointer items-center gap-2.5 rounded-xl border bg-card ps-2.5 pe-3.5 text-start text-sm outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        role === who ? "border-foreground/40" : "border-border",
      )}
    >
      <BotAvatar id={who} appearance={ROLES[who].look} state="idle" size={24} />
      <span>
        <span className="block font-medium">{ROLES[who].name}</span>
        <span className="block max-w-36 truncate text-xs text-muted-foreground">
          {who === "planner"
            ? "Plans it first"
            : setup.models[who] === null
              ? builderNote
              : modelName(setup.models[who])}
        </span>
      </span>
    </button>
  );
  const addable = (path: FactoryPath, added: Added) =>
    has(path, added) ? (
      chip(added)
    ) : (
      <button
        type="button"
        disabled={!canSave}
        onClick={() => toggle(path, added)}
        className="flex h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border px-3.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <PlusIcon aria-hidden className="size-4" />
        Add a {added}
      </button>
    );

  return (
    <FactoryFrame header={header}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto lg:flex-row lg:overflow-visible">
        <div className="min-w-0 px-5 pt-5 pb-10 lg:min-h-0 lg:flex-1 lg:overflow-auto">
          <h1 className="text-xl font-semibold">How work gets done</h1>
          <p className="pt-1 text-sm text-muted-foreground">
            Every job follows one of these paths. Your lead picks which one. Nothing reaches your
            real app until you say OK.
          </p>
          {saved === null ? (
            <p className="mt-4 rounded-xl border border-warning/30 bg-warning-surface px-3.5 py-2.5 text-sm text-warning-foreground">
              This isn't on yet. Until you turn it on, jobs go from the builder straight to you.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="pt-4 text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
          {PATHS.map(({ path, title, examples }) => {
            const steps: ReadonlyArray<readonly [key: string, step: ReactNode]> = [
              ...(path === "careful"
                ? ([
                    ["plan", chip("planner")],
                    ["ask", <You key="ask">Asks you</You>],
                  ] as const)
                : []),
              ["build", chip("builder")],
              ["check", addable(path, "checker")],
              ["test", addable(path, "tester")],
              ["ok", <You key="ok">You say OK</You>],
            ];
            return (
              <section
                key={path}
                aria-label={title}
                className="mt-5 border-t border-border pt-5 text-sm"
              >
                <h2 className="font-medium">{title}</h2>
                <p className="text-muted-foreground">{examples}</p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 pt-3">
                  {steps.map(([key, step]) => (
                    <span key={key} className="flex items-center gap-2">
                      {step}
                      <ArrowRightIcon aria-hidden className="size-4 text-muted-foreground" />
                    </span>
                  ))}
                  <span className="flex items-center gap-1.5">
                    <CheckIcon aria-hidden className="size-4 text-success-foreground" />
                    In your app
                  </span>
                </div>
              </section>
            );
          })}
        </div>
        <PanelEdge
          panel={panel}
          of="next"
          label="Resize the worker's settings"
          min={280}
          rest={360}
          className="hidden lg:block"
        />
        <aside
          aria-label={ROLES[role].name}
          style={panel.style}
          className="flex shrink-0 flex-col gap-5 border-t border-border p-5 text-sm lg:min-h-0 lg:w-[var(--panel-width,20rem)] lg:overflow-auto lg:border-s lg:border-t-0"
        >
          <div>
            <div className="flex items-center gap-2.5">
              <BotAvatar id={role} appearance={ROLES[role].look} state="idle" size={28} />
              <h2 className="font-medium">{ROLES[role].name}</h2>
            </div>
            <p className="pt-2 text-muted-foreground">{ROLES[role].what}</p>
          </div>
          {shown === null ? (
            <p className="text-muted-foreground">
              This is the lead you talk to. Change its AI on its own page, under Bots in the
              sidebar.
            </p>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <h3 className="text-muted-foreground">Which AI does it</h3>
              {model === null ? <p>{builderNote} for each job.</p> : null}
              {model !== null ? (
                <ProviderModelPicker
                  environmentId={environmentId}
                  activeInstanceId={model.instanceId}
                  model={model.model}
                  lockedProvider={null}
                  instanceEntries={entries}
                  modelOptionsByInstance={models}
                  disabled={!canSave}
                  triggerLabel={modelName(model)}
                  triggerClassName="border border-border"
                  onInstanceModelChange={(instanceId, slug) =>
                    change({
                      models: { ...setup.models, [shown]: { instanceId, model: slug } },
                    })
                  }
                />
              ) : null}
              {shown === "builder" && (model !== null || fallback) ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canSave}
                  onClick={() =>
                    change({
                      models: { ...setup.models, builder: model === null ? fallback : null },
                    })
                  }
                >
                  {model === null ? "Always use the same one" : "Let the lead pick"}
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Uses the AI plans you already pay for. Each extra step uses more of them.
              </p>
            </div>
          )}
          {role === "checker" || role === "tester" ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="pb-2 text-muted-foreground">Looks at</legend>
              {PATHS.map(({ path, title }) => (
                <label key={path} className="flex cursor-pointer items-center gap-2.5">
                  <Checkbox
                    checked={has(path, role)}
                    disabled={!canSave}
                    onCheckedChange={() => toggle(path, role)}
                  />
                  {title}
                </label>
              ))}
            </fieldset>
          ) : null}
        </aside>
      </div>
    </FactoryFrame>
  );
}

function You({ children }: { readonly children: ReactNode }) {
  return (
    <span className="flex h-12 items-center gap-2 rounded-xl border border-warning/30 bg-warning-surface px-3.5 text-sm font-medium text-warning-foreground">
      <HandIcon aria-hidden className="size-4" />
      {children}
    </span>
  );
}
