export const STAGING_BADGE_TITLE =
  "Connected to Staging — test data only, separate from Production";

export function StagingBadge({ subtle = false }: { subtle?: boolean }) {
  return (
    <span
      data-environment-badge="staging"
      title={STAGING_BADGE_TITLE}
      className={
        subtle
          ? "inline-flex items-center rounded-md border border-internal-300 bg-internal-50 px-2 py-0.5 text-micro font-semibold uppercase tracking-[0.14em] text-internal-800"
          : "inline-flex items-center rounded-md border-2 border-internal-500 bg-internal-300 px-2.5 py-1 text-micro font-bold uppercase tracking-[0.16em] text-internal-900 shadow-card"
      }
    >
      STAGING
    </span>
  );
}
