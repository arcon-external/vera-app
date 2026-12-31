import type { JSX } from "react";
import {
  companyLabelsRefusal,
  groupCompanyLabels,
  placeholderTokens,
  validateCompanyLabelSet,
  type CompanyLabelEntry,
} from "../companyLabels";
import { Badge, Card, SaveStateChip, SectionHeading, StatusBanner, fieldClass } from "./ui";

function spansBothColumns(entry: CompanyLabelEntry): boolean {
  return entry.MaxLength > 60;
}

export function CompanyTemplatePanel(props: {
  labels: CompanyLabelEntry[] | null;
  saveState: "saved" | "dirty" | "saving";
  error: string | null;
  notice: string | null;
  onChange: (key: string, value: string) => void;
}): JSX.Element {
  const { labels, saveState, error, notice, onChange } = props;

  if (labels === null) {
    return (
      <Card className="p-5">
        <SectionHeading title="Document wording" />
        <div className="h-48 animate-pulse rounded-xl bg-paper-muted" aria-label="Loading document wording" />
      </Card>
    );
  }

  const invalid = validateCompanyLabelSet(labels);
  const refusal = companyLabelsRefusal(labels);
  const groups = groupCompanyLabels(labels);

  return (
    <Card className="p-5">
      <SectionHeading title="Document wording" action={<SaveStateChip state={saveState} />} />
      <p className="max-w-2xl text-body text-ink-600">
        What prints on every customer quotation. Each field is named after its
        built-in wording and holds what the document says today; type over a
        value to change it, and empty a field to restore the built-in. The
        wording saves with the button below, together with the four colours,
        and quotations already issued keep the wording they were exported with.
      </p>
      {error ? (
        <div className="mt-4">
          <StatusBanner tone="danger">{error}</StatusBanner>
        </div>
      ) : null}
      {error === null && notice !== null ? (
        <div className="mt-4">
          <StatusBanner tone="info">{notice}</StatusBanner>
        </div>
      ) : null}
      {refusal ? (
        <p className="mt-4 text-caption leading-relaxed text-danger-600">
          {refusal}
        </p>
      ) : null}

      <div className="mt-5 grid gap-6">
        {groups.map((group) => (
          <section key={group.id}>
            <h3 className="mb-1 text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
              {group.title}
            </h3>
            <p className="mb-3 max-w-2xl text-caption leading-relaxed text-ink-400">
              {group.hint}
            </p>
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {group.entries.map((entry) => {
                const cleared = entry.Value.trim() === "";
                const overridden = !cleared && entry.Value !== entry.Default;
                const message = invalid[entry.Key];
                const tokens = entry.Terms ? placeholderTokens(entry) : [];
                return (
                  <div
                    key={entry.Key}
                    className={`min-w-0${spansBothColumns(entry) ? " sm:col-span-2" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-caption font-medium text-ink-600">
                          {entry.Default}
                        </span>
                        {cleared ? <Badge tone="neutral">Built-in</Badge> : null}
                      </span>
                      {overridden ? (
                        <button
                          type="button"
                          onClick={() => onChange(entry.Key, "")}
                          aria-label={`Reset ${entry.Default} to the built-in wording`}
                          className="shrink-0 rounded px-1 text-caption text-ink-400 hover:text-danger-600 hover:underline"
                        >
                          Reset
                        </button>
                      ) : null}
                    </div>
                    <input
                      type="text"
                      value={entry.Value}
                      placeholder={entry.Default}
                      maxLength={entry.MaxLength}
                      spellCheck={false}
                      autoComplete="off"
                      aria-label={`Document wording: ${entry.Default}`}
                      aria-invalid={message ? true : undefined}
                      onChange={(event) => onChange(entry.Key, event.target.value)}
                      className={`${fieldClass} ${
                        message ? "border-danger-300 focus:border-danger-400" : ""
                      }`}
                    />
                    {entry.Terms && tokens.length > 0 ? (
                      <p className="mt-1 text-caption leading-snug text-ink-400">
                        {`Placeholders: ${tokens.join(", ")}. Each fills in from the quotation when it prints.`}
                      </p>
                    ) : null}
                    {message ? (
                      <p className="mt-1 text-caption leading-snug text-danger-600">
                        {message}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Card>
  );
}
