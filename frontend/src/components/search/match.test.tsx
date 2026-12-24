import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HighlightMatches, matchesSearch, searchTokens } from "./match";

describe("search matching (one rule for every client-side filter)", () => {
  it("splits on whitespace, lower-cases and drops empties", () => {
    expect(searchTokens("  PT  Infineon\tbatam ")).toEqual(["pt", "infineon", "batam"]);
    expect(searchTokens("   ")).toEqual([]);
  });

  it("matches when every token is found in some field, in any order", () => {
    const fields = ["PT. Infineon Technologies Batam", "1502260042"];
    expect(matchesSearch("batam 1502", fields)).toBe(true);
    expect(matchesSearch("INFINEON", fields)).toBe(true);
    expect(matchesSearch("batam jakarta", fields)).toBe(false);
  });

  it("matches everything for an empty query and ignores missing fields", () => {
    expect(matchesSearch("", ["anything"])).toBe(true);
    expect(matchesSearch("x", [undefined, null, ""])).toBe(false);
  });

  it("highlights every token occurrence without changing the text", () => {
    const html = renderToStaticMarkup(
      <HighlightMatches text="Cooling tower repair, tower 2" query="tower REP" />
    );
    expect(html).toBe(
      'Cooling <mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">tower</mark> <mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">rep</mark>air, <mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">tower</mark> 2'
    );
  });

  it("renders plain text when there is nothing to highlight", () => {
    expect(renderToStaticMarkup(<HighlightMatches text="Chiller" query="" />)).toBe("Chiller");
    expect(renderToStaticMarkup(<HighlightMatches text="Chiller" query="pump" />)).toBe("Chiller");
  });

  it("treats regex characters in the query literally", () => {
    const html = renderToStaticMarkup(<HighlightMatches text="Rp1.250 (net)" query="(net)" />);
    expect(html).toContain("<mark");
    expect(html).toContain(">(net)</mark>");
  });
});
