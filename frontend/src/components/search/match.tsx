// rc5 (#733): the one matching rule for every search in Vera. Case-insensitive,
// whitespace tokens ANDed, each token found anywhere in any field. The server
// lists (quotation Archive/Drafts, Fulfillment) use the same rule in SQL; the
// client-side filters (Users, Clients, line match) call matchesSearch.

import type { ReactNode } from "react";

/** The query's lower-cased whitespace tokens; empty for a blank query. */
export function searchTokens(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter((token) => token !== "");
}

/** True when every token appears in at least one field (empty query: true). */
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

/**
 * Marks every occurrence of every query token in `text`. The text content is
 * unchanged, so tests and screen readers read the same string.
 */
export function HighlightMatches({ text, query }: { text: string; query: string }): ReactNode {
  const tokens = searchTokens(query);
  if (tokens.length === 0 || text === "") return text;
  // Longest first, so "tower" wins over "to" at the same position.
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
