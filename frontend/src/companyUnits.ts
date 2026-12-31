export type CompanyUnitOption = {
  value: string;
  label: string;
};

export const UOM_VALUE_MAX = 12;
export const UOM_LABEL_MAX = 20;

export function unitValueShaped(value: string): boolean {
  return /^[A-Za-z0-9\-/.]+$/.test(value);
}

export function validateCompanyUnits(
  units: CompanyUnitOption[],
  canonical: string
): string | null {
  if (units.length === 0) {
    return "At least one unit of measure is required.";
  }
  const seen = new Set<string>();
  for (let i = 0; i < units.length; i++) {
    const position = i + 1;
    const value = units[i].value.trim();
    if (value === "") return `Unit ${position}: value is required.`;
    if (value.length > UOM_VALUE_MAX) {
      return `Unit ${position}: value "${value}" is too long (max ${UOM_VALUE_MAX} characters).`;
    }
    if (!unitValueShaped(value)) {
      return `Unit ${position}: value "${value}" is not shaped like a unit label. Use letters, digits, and - / . only.`;
    }
    const label = units[i].label.trim();
    if (label === "") return `Unit ${position}: label is required.`;
    if (label.length > UOM_LABEL_MAX) {
      return `Unit ${position}: label "${label}" is too long (max ${UOM_LABEL_MAX} characters).`;
    }
    const folded = value.toLowerCase();
    if (seen.has(folded)) {
      return `Unit ${position}: value "${value}" duplicates an earlier unit (case-insensitively).`;
    }
    seen.add(folded);
  }
  const canonicalTrimmed = canonical.trim();
  if (
    canonicalTrimmed !== "" &&
    !units.some((unit) => unit.value === canonicalTrimmed)
  ) {
    return `The canonical unit "${canonicalTrimmed}" must stay on the list.`;
  }
  return null;
}

export function addCompanyUnit(units: CompanyUnitOption[]): CompanyUnitOption[] {
  return [...units, { value: "", label: "" }];
}

export function removeCompanyUnit(
  units: CompanyUnitOption[],
  index: number
): CompanyUnitOption[] {
  return units.filter((_, i) => i !== index);
}

export function patchCompanyUnit(
  units: CompanyUnitOption[],
  index: number,
  patch: Partial<CompanyUnitOption>
): CompanyUnitOption[] {
  return units.map((unit, i) => (i === index ? { ...unit, ...patch } : unit));
}

export function moveCompanyUnit(
  units: CompanyUnitOption[],
  index: number,
  direction: -1 | 1
): CompanyUnitOption[] {
  const target = index + direction;
  if (target < 0 || target >= units.length) return units;
  const next = [...units];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
