import type { JSX } from "react";
import { isCompleteHex } from "../company";
import { fieldClass } from "./ui";

export function ThemeColorField(props: {
  section: string;
  label: string;
  hint: string;
  value: string;
  fallback: string;
  onChange: (next: string) => void;
}): JSX.Element {
  const { section, label, hint, value, fallback, onChange } = props;
  const trimmed = value.trim();
  const effective = trimmed === "" ? fallback : trimmed;
  const pickerValue = isCompleteHex(effective) ? effective : fallback;
  return (
    <label className="flex flex-col gap-1.5" title={`${label}: ${hint}`}>
      <span className="text-caption font-medium text-ink-600">{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="color"
          value={pickerValue}
          onChange={(event) => onChange(event.target.value)}
          aria-label={`${section} ${label} color picker`}
          className="h-9 w-10 shrink-0 rounded-md border border-rule bg-white p-1"
        />
        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={fallback}
          spellCheck={false}
          autoComplete="off"
          aria-label={`${section} ${label} hex value`}
          className={`${fieldClass} font-mono`}
        />
      </span>
      <span className="text-caption leading-snug text-ink-400">{hint}</span>
    </label>
  );
}
