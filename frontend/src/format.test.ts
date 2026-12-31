import {
  decorateMoney,
  formatMoney,
  formatMoneyInput,
  parseMoneyInput,
  type CurrencyInfo,
} from "./format";

const USD: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};
const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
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
const VND: CurrencyInfo = {
  code: "VND",
  exponent: 0,
  symbol: "₫",
  position: "after",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: true,
};
const AED: CurrencyInfo = {
  code: "AED",
  exponent: 2,
  symbol: "AED",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: true,
};
const JPY: CurrencyInfo = {
  code: "JPY",
  exponent: 0,
  symbol: "¥",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

const ALL_ENTRIES: Array<{
  entry: CurrencyInfo;
  minor: number;
  want: string;
}> = [
  {
    entry: AED,
    minor: 1500000,
    want: "AED 15,000.00",
  },
  {
    entry: {
      code: "AUD",
      exponent: 2,
      symbol: "A$",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "A$15,000.00",
  },
  {
    entry: {
      code: "CNY",
      exponent: 2,
      symbol: "CN¥",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "CN¥15,000.00",
  },
  { entry: EUR, minor: 1500000, want: "15.000,00 €" },
  {
    entry: {
      code: "GBP",
      exponent: 2,
      symbol: "£",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "£15,000.00",
  },
  {
    entry: {
      code: "HKD",
      exponent: 2,
      symbol: "HK$",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "HK$15,000.00",
  },
  { entry: IDR, minor: 15000000, want: "Rp15.000.000" },
  {
    entry: {
      code: "INR",
      exponent: 2,
      symbol: "₹",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "₹15,000.00",
  },
  { entry: JPY, minor: 15000000, want: "¥15,000,000" },
  {
    entry: {
      code: "KRW",
      exponent: 0,
      symbol: "₩",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 15000000,
    want: "₩15,000,000",
  },
  {
    entry: {
      code: "MYR",
      exponent: 2,
      symbol: "RM",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "RM15,000.00",
  },
  {
    entry: {
      code: "PHP",
      exponent: 2,
      symbol: "₱",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "₱15,000.00",
  },
  {
    entry: {
      code: "SGD",
      exponent: 2,
      symbol: "S$",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "S$15,000.00",
  },
  {
    entry: {
      code: "THB",
      exponent: 2,
      symbol: "฿",
      position: "before",
      groupSep: ",",
      decimalSep: ".",
      symbolSpaced: false,
    },
    minor: 1500000,
    want: "฿15,000.00",
  },
  { entry: USD, minor: 1500000, want: "$15,000.00" },
  { entry: VND, minor: 15000000, want: "15.000.000 ₫" },
];

describe("formatMoney agrees with Go character-for-character", () => {
  it("renders the issue's own example from integers", () => {
    expect(formatMoney(USD, 1500000)).toBe("$15,000.00");
    expect(formatMoney(IDR, 15000000)).toBe("Rp15.000.000");
  });

  it("matches Go's decorated output on every catalogue entry", () => {
    for (const { entry, minor, want } of ALL_ENTRIES) {
      expect(formatMoney(entry, minor), entry.code).toBe(want);
    }
  });

  it("reads the same integer differently per exponent", () => {
    expect(formatMoney(IDR, 1500000)).toBe("Rp1.500.000");
    expect(formatMoney(USD, 1500000)).toBe("$15,000.00");
  });

  it("pads the fraction to the exponent", () => {
    expect(formatMoney(USD, 0)).toBe("$0.00");
    expect(formatMoney(USD, 1)).toBe("$0.01");
    expect(formatMoney(USD, 100)).toBe("$1.00");
    expect(formatMoney(IDR, 0)).toBe("Rp0");
  });

  it("keeps Go's symbol-outside-minus order for negatives", () => {
    expect(formatMoney(USD, -150000)).toBe("$-1,500.00");
    expect(formatMoney(IDR, -2500000)).toBe("Rp-2.500.000");
  });

  it("falls back to IDR separators for a malformed entry", () => {
    const malformed: CurrencyInfo = {
      code: "XX",
      exponent: 0,
      symbol: "Rp",
      position: "before",
      groupSep: ",",
      decimalSep: ",",
      symbolSpaced: false,
    };
    expect(formatMoney(malformed, 15000000)).toBe("Rp15.000.000");
  });
});

describe("parseMoneyInput mirrors Go's ParseMinor", () => {
  it("parses Go's TestParseMinor cases", () => {
    const cases: Array<[CurrencyInfo, string, number]> = [
      [USD, "15000.00", 1500000],
      [USD, "15,000.00", 1500000],
      [USD, "15,000", 1500000],
      [USD, "0.01", 1],
      [USD, "1.5", 150],
      [USD, "-1,500.00", -150000],
      [IDR, "15.000.000", 15000000],
      [IDR, "15000000", 15000000],
      [IDR, "0", 0],
      [EUR, "1.234,56", 123456],
      [JPY, "1,500", 1500],
      [VND, "15.000", 15000],
    ];
    for (const [entry, text, want] of cases) {
      expect(parseMoneyInput(entry, text), `${entry.code} ${text}`).toBe(want);
    }
  });

  it("never silently returns 0 for formatted money", () => {
    const parsed = parseMoneyInput(USD, "$1,500.00");
    expect(parsed).not.toBe(0);
    expect(parsed).toBe(150000);
  });

  it("strips each entry's own symbol and spacing", () => {
    expect(parseMoneyInput(IDR, "Rp15.000.000")).toBe(15000000);
    expect(parseMoneyInput(EUR, "1.234,56 €")).toBe(123456);
    expect(parseMoneyInput(EUR, "1.234,56\u00a0€")).toBe(123456);
    expect(parseMoneyInput(AED, "AED 15,000.00")).toBe(1500000);
    expect(parseMoneyInput(VND, "15.000 ₫")).toBe(15000);
  });

  it("refuses what Go refuses, returning 0", () => {
    const refusals: Array<[CurrencyInfo, string]> = [
      [USD, ""],
      [USD, "abc"],
      [USD, "15,00.00"],
      [USD, "1,50,00.00"],
      [USD, "15.000,00"],
      [USD, "15.000"],
      [USD, "1.005"],
      [IDR, "15,5"],
      [IDR, "15.000,5"],
      [JPY, "1500.5"],
      [EUR, "1,234.56"],
    ];
    for (const [entry, text] of refusals) {
      expect(parseMoneyInput(entry, text), `${entry.code} ${text}`).toBe(0);
    }
  });
});

describe("formatMoneyInput", () => {
  it("leaves empty empty", () => {
    expect(formatMoneyInput(USD, "")).toBe("");
    expect(formatMoneyInput(IDR, "")).toBe("");
  });

  it("renders stored minor-unit digit strings", () => {
    expect(formatMoneyInput(USD, "150000")).toBe("$1,500.00");
    expect(formatMoneyInput(IDR, "15000000")).toBe("Rp15.000.000");
    expect(formatMoneyInput(EUR, "123456")).toBe("1.234,56 €");
    expect(formatMoneyInput(VND, "15000")).toBe("15.000 ₫");
  });

  it("reads half-typed decimals with major-unit semantics", () => {
    expect(formatMoneyInput(USD, "15.5")).toBe("$15.50");
    expect(formatMoneyInput(USD, "15.")).toBe("$15.00");
  });

  it("round-trips fed-back formatted output", () => {
    expect(formatMoneyInput(USD, "$1,500.00")).toBe("$1,500.00");
    expect(formatMoneyInput(IDR, "Rp15.000.000")).toBe("Rp15.000.000");
    expect(formatMoneyInput(EUR, "1.234,56 €")).toBe("1.234,56 €");
  });

  it("reads pasted grouped figures with major-unit semantics", () => {
    expect(formatMoneyInput(USD, "15,000")).toBe("$15,000.00");
    expect(formatMoneyInput(IDR, "15.000")).toBe("Rp15.000");
  });
});

describe("format and parse are inverses across the catalogue", () => {
  it("every entry parses its own formatted output back", () => {
    for (const { entry, minor } of ALL_ENTRIES) {
      expect(parseMoneyInput(entry, formatMoney(entry, minor)), entry.code).toBe(
        minor
      );
    }
  });
});

describe("decorateMoney agrees with Go's Decorate per entry", () => {
  it("decorates every catalogue entry's bare figure exactly as Go does", () => {
    const cases: Array<[CurrencyInfo, string, string]> = [
      [AED, "15,000.00", "AED 15,000.00"],
      [USD, "15,000.00", "$15,000.00"],
      [EUR, "1.234,56", "1.234,56 €"],
      [JPY, "15,000,000", "¥15,000,000"],
      [VND, "15.000.000", "15.000.000 ₫"],
      [IDR, "15.000.000", "Rp15.000.000"],
    ];
    for (const [entry, bare, want] of cases) {
      expect(decorateMoney(entry, bare), entry.code).toBe(want);
    }
  });

  it("keeps Go's symbol-outside-minus order for signed bare figures", () => {
    expect(decorateMoney(USD, "-1,500.00")).toBe("$-1,500.00");
    expect(decorateMoney(IDR, "-2.500.000")).toBe("Rp-2.500.000");
    expect(decorateMoney(EUR, "-1.234,56")).toBe("-1.234,56 €");
  });

  it("decorates zero and unknown codes as Go does", () => {
    expect(decorateMoney(USD, "0.00")).toBe("$0.00");
    expect(decorateMoney(IDR, "1.000")).toBe("Rp1.000");
  });

  it("agrees with formatMoney on every catalogue entry", () => {
    for (const { entry, minor } of ALL_ENTRIES) {
      const bare = formatMoney(entry, minor)
        .replace(entry.symbol, "")
        .trim();
      expect(decorateMoney(entry, bare), entry.code).toBe(
        formatMoney(entry, minor)
      );
    }
  });
});

describe("the keystroke round trip, joined end to end", () => {
  it("type 15000.00, store 1500000, see $15,000.00 at every hop", () => {
    const stored = parseMoneyInput(USD, "15000.00");
    expect(stored).toBe(1500000);
    expect(formatMoneyInput(USD, String(stored))).toBe("$15,000.00");
    expect(formatMoney(USD, stored)).toBe("$15,000.00");
    expect(decorateMoney(USD, "15,000.00")).toBe("$15,000.00");

    const idrStored = parseMoneyInput(IDR, "15.000.000");
    expect(idrStored).toBe(15000000);
    expect(formatMoneyInput(IDR, String(idrStored))).toBe("Rp15.000.000");
    expect(formatMoney(IDR, idrStored)).toBe("Rp15.000.000");
    expect(decorateMoney(IDR, "15.000.000")).toBe("Rp15.000.000");
  });
});
