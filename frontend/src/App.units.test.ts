import { describe, expect, it } from "vitest";
import { isAdminPage, newItem, normalizeUoM } from "./App";

const SERVED: { value: string; label: string }[] = [
  { value: "Lot", label: "Lot" },
  { value: "Pc", label: "Pc" },
  { value: "meter", label: "meter" },
  { value: "m2", label: "m²" },
  { value: "Week", label: "Week" },
];

describe("newItem default unit", () => {
  it("carries the canonical unit it is given, not a hardcoded one", () => {
    expect(newItem(0, "Week").uom).toBe("Week");
    expect(newItem(3, "Pc").uom).toBe("Pc");
  });

  it("keeps its key and the rest of the empty-line shape", () => {
    const item = newItem(7, "m2");
    expect(item.key).toBe(7);
    expect(item.qty).toBe("1");
    expect(item.unitPrice).toBe("");
    expect(item.subItems).toEqual([]);
  });
});

describe("normalizeUoM paste fallback", () => {
  it("falls an empty or unrecognised cell back to the canonical unit, not 'Lot'", () => {
    expect(normalizeUoM("", SERVED, "Week")).toBe("Week");
    expect(normalizeUoM("   ", SERVED, "Week")).toBe("Week");
    expect(normalizeUoM("not a unit", SERVED, "Week")).toBe("Week");
    expect(normalizeUoM("installation of forty units", SERVED, "Week")).toBe("Week");
  });

  it("folds an exact value case-insensitively onto the served spelling", () => {
    expect(normalizeUoM("pc", SERVED, "Week")).toBe("Pc");
    expect(normalizeUoM("LOT", SERVED, "Week")).toBe("Lot");
    expect(normalizeUoM("week", SERVED, "Week")).toBe("Week");
  });

  it("folds the area/volume and plural aliases onto the served values", () => {
    expect(normalizeUoM("m²", SERVED, "Week")).toBe("m2");
    expect(normalizeUoM("m³", SERVED, "Week")).toBe("Week");
    expect(normalizeUoM("sqm", SERVED, "Week")).toBe("m2");
    expect(normalizeUoM("meters", SERVED, "Week")).toBe("meter");
    expect(normalizeUoM("mtr", SERVED, "Week")).toBe("meter");
  });

  it("resolves an alias target against the served list, not blindly", () => {
    expect(normalizeUoM("pcs", SERVED, "Week")).toBe("Pc");
    const withoutPc = SERVED.filter((unit) => unit.value !== "Pc");
    expect(normalizeUoM("pcs", withoutPc, "Week")).toBe("Week");
    expect(normalizeUoM("mtr", withoutPc, "Week")).toBe("meter");
  });

  it("returns the served spelling, so m2 stays m2 even though its label is m²", () => {
    expect(normalizeUoM("M2", SERVED, "Week")).toBe("m2");
  });
});

describe("isAdminPage (#683)", () => {
  it("treats Reports as an admin page alongside the admin tabs", () => {
    expect(isAdminPage("reports")).toBe(true);
    expect(isAdminPage("admin-clients")).toBe(true);
    expect(isAdminPage("home")).toBe(false);
    expect(isAdminPage("po")).toBe(false);
    expect(isAdminPage("create")).toBe(false);
  });
});
