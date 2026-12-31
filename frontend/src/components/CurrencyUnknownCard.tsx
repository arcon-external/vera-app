import { Button, Card } from "./ui";

export function CurrencyUnknownCard({
  code,
  onRetry,
}: {
  code: string;
  onRetry: () => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-rule bg-paper-subtle text-ink-400">
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
            <path d="M8 1.333l5.333 10H2.667z" />
            <path d="M8 6v2.667M8 10.667h.007" />
          </svg>
        </span>
        <p className="text-lead font-medium text-ink-900">Amounts are hidden</p>
        <p className="max-w-md text-body text-ink-500">
          The company currency is {code}, but the currency list could not be
          loaded, so Vera cannot tell which denomination these figures are in.
          Nothing is shown rather than the wrong symbol. Saved work is not
          affected.
        </p>
        <Button variant="primary" onClick={onRetry} className="mt-1">
          Try again
        </Button>
      </div>
    </Card>
  );
}
