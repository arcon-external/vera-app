import type { ReactNode } from "react";

export function searchTokens(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter((token) => token !== "");
}

export function matchesSearch(
  query: string,
  fields: readonly (string | number | null | undefined)[]
): boolean {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return true;
  const haystack = fields
    .filter((field) => field !== null && field !== undefined && field !== "")
    .map((field) => String(field).toLowerCase());
  return tokens.every((token) => haystack.some((field) => field.includes(token)));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const MARK_CLASS = "rounded-sm bg-accent-100 text-inherit";

export function HighlightMatches({ text, query }: { text: string; query: string }): ReactNode {
  const tokens = searchTokens(query);
  if (tokens.length === 0 || text === "") return text;
  const pattern = new RegExp(
    `(${[...tokens].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|")})`,
    "gi"
  );
  const parts = text.split(pattern);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} data-search-match="" className={MARK_CLASS}>
        {part}
      </mark>
    ) : (
      part
    )
  );
}
