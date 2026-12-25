import { useState } from "react";
import {
  HOLD_DURATIONS,
  loadRowActionSettings,
  saveRowActionSettings,
  type HoldStep,
  type RowActionSettings,
} from "../rowActions";
import { useToast } from "../toast";

const STEPS: Array<{ id: HoldStep; label: string }> = [
  { id: "quick", label: "Quick" },
  { id: "normal", label: "Normal" },
  { id: "relaxed", label: "Relaxed" },
];

/**
 * #746: the row actions' preferences, beside the row shortcuts. Device-local,
 * like the shortcuts: a right-hand or a trackpad user may want them different.
 */
export function RowActionsSettings() {
  const [settings, setSettings] = useState<RowActionSettings>(() => loadRowActionSettings());
  const { pushToast } = useToast();
  const update = (next: RowActionSettings) => {
    try {
      saveRowActionSettings(next);
    } catch {
      pushToast("error", "We couldn't save this setting on this device.");
      return;
    }
    setSettings(next);
  };
  return (
    <div data-row-action-settings="" className="mt-6 grid gap-4 border-t border-rule pt-5 md:grid-cols-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="block text-small text-ink-700">Show row actions as a list</span>
          <span className="mt-0.5 block text-caption leading-snug text-ink-400">
            A hold or a right-click on a row opens the plain list instead of the ring
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.list}
          aria-label="Show row actions as a list"
          onClick={() => update({ ...settings, list: !settings.list })}
          className={`relative mt-0.5 inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-colors duration-200 ease-out-quart focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/50 ${
            settings.list ? "border-accent-700 bg-accent-600" : "border-rule-strong bg-paper-sunk"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(60,52,34,0.25)] transition-transform duration-200 ease-out-quart ${
              settings.list ? "translate-x-[18px]" : "translate-x-[2px]"
            }`}
          />
        </button>
      </div>
      <div className="min-w-0">
        <span id="row-hold-label" className="block text-small text-ink-700">
          Hold to open
        </span>
        <span className="mt-0.5 block text-caption leading-snug text-ink-400">
          How long to hold on a row before its actions open
        </span>
        <div
          role="radiogroup"
          aria-label="Hold to open"
          className="mt-2 inline-flex rounded-lg border border-rule bg-paper-muted p-0.5"
        >
          {STEPS.map((step) => {
            const selected = settings.hold === step.id;
            return (
              <button
                key={step.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => update({ ...settings, hold: step.id })}
                className={`min-h-8 rounded-md px-3 py-1.5 text-small font-medium transition-colors duration-150 ease-out-quart focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                  selected ? "bg-white text-ink-950 shadow-card" : "text-ink-500 hover:text-ink-800"
                }`}
              >
                {step.label}{" "}
                <span
                  className={`font-normal tabular-nums ${selected ? "text-ink-500" : "text-ink-400"}`}
                >
                  {HOLD_DURATIONS[step.id]}ms
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
