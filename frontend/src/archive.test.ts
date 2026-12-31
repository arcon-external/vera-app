import type { CurrencyInfo } from "./format";
import { resolveCurrencyEntry, resolveLiveEntry } from "./archive";

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const USD: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

const EUR: CurrencyInfo = {
  code: "EUR",
  exponent: 2,
  symbol: "€",
  position: "after",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: true,
};

describe("resolveCurrencyEntry", () => {
  it("resolves a revision code to its catalogue entry, not the live one", () => {
    expect(resolveCurrencyEntry([IDR, USD, EUR], "USD", IDR)).toBe(USD);
    expect(resolveCurrencyEntry([IDR, USD, EUR], "EUR", IDR)).toBe(EUR);
  });

  it("matches codes case-insensitively with surrounding space", () => {
    expect(resolveCurrencyEntry([IDR, USD], " usd ", IDR)).toBe(USD);
  });

  it("falls back to the live entry when the code is missing", () => {
    expect(resolveCurrencyEntry([IDR, USD], "", USD)).toBe(USD);
    expect(resolveCurrencyEntry([IDR, USD], undefined, USD)).toBe(USD);
  });

  it("falls back to the live entry when the catalogue has not loaded", () => {
    expect(resolveCurrencyEntry(null, "USD", IDR)).toBe(IDR);
    expect(resolveCurrencyEntry(undefined, "USD", USD)).toBe(USD);
  });

  it("falls back to the live entry for an unknown code", () => {
    expect(resolveCurrencyEntry([IDR, USD], "XX", USD)).toBe(USD);
  });
});

const CATALOGUE: CurrencyInfo[] = [IDR, USD, EUR];

describe("resolveLiveEntry", () => {
  it("returns null for a non-IDR profile when the catalogue has not loaded", () => {
    expect(resolveLiveEntry(null, "USD", IDR)).toBeNull();
    expect(resolveLiveEntry(null, "USD", IDR)).not.toBe(IDR);
    expect(resolveLiveEntry(undefined, "USD", IDR)).toBeNull();
  });

  it("keeps the IDR fallback for the IDR path, with no catalogue at all", () => {
    expect(resolveLiveEntry(null, "IDR", IDR)).toBe(IDR);
    expect(resolveLiveEntry(null, " idr ", IDR)).toBe(IDR);
    expect(resolveLiveEntry(null, "", IDR)).toBe(IDR);
    expect(resolveLiveEntry(null, undefined, IDR)).toBe(IDR);
  });

  it("resolves the profile code from the loaded catalogue", () => {
    expect(resolveLiveEntry(CATALOGUE, "USD", IDR)).toBe(USD);
    expect(resolveLiveEntry(CATALOGUE, " usd ", IDR)).toBe(USD);
    expect(resolveLiveEntry(CATALOGUE, "EUR", IDR)).toBe(EUR);
  });

  it("returns null for any code the catalogue does not carry", () => {
    expect(resolveLiveEntry(CATALOGUE, "JPY", IDR)).toBeNull();
    expect(resolveLiveEntry(CATALOGUE, "", IDR)).toBe(IDR);
  });

  it("returns null for every non-IDR catalogue code while the catalogue is absent", () => {
    for (const entry of CATALOGUE) {
      if (entry.code === "IDR") continue;
      expect(resolveLiveEntry(null, entry.code, IDR)).toBeNull();
    }
  });
});
