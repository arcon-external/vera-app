// rc5 (#733): a From/To date pair for a filter panel. Native date inputs
// (YYYY-MM-DD values), one legend, two short visible labels.
//
// FROZEN INTERFACE (DateRangeFieldProps).

import { fieldClass } from "../ui";

export interface DateRangeFieldProps {
  /** Legend, e.g. "Received". */
  label: string;
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
  /** Accessible names; default "<label> from" / "<label> to". */
  fromLabel?: string;
  toLabel?: string;
}

export function DateRangeField({ label, from, to, onChange, fromLabel, toLabel }: DateRangeFieldProps) {
  const fromName = fromLabel ?? `${label} from`;
  const toName = toLabel ?? `${label} to`;
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-small font-medium text-ink-700">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">
          <span className="text-caption text-ink-500">From</span>
          <input
            type="date"
            aria-label={fromName}
            className={`${fieldClass} tnum`}
            value={from}
            max={to === "" ? undefined : to}
            onChange={(event) => onChange({ from: event.target.value, to })}
          />
        </label>
        <label className="grid gap-1">
          <span className="text-caption text-ink-500">To</span>
          <input
            type="date"
            aria-label={toName}
            className={`${fieldClass} tnum`}
            value={to}
            min={from === "" ? undefined : from}
            onChange={(event) => onChange({ from, to: event.target.value })}
          />
        </label>
      </div>
    </fieldset>
  );
}
