export interface CompanyLabelEntry {
  Key: string;
  Value: string;
  Default: string;
  MaxLength: number;
  Terms: boolean;
}

export const LABEL_GROUPS: {
  id: string;
  title: string;
  hint: string;
  keys: string[];
}[] = [
  {
    id: "document",
    title: "Document",
    hint: "The title, the headings, the meta strip, the subject, the note heading and the closing sentence.",
    keys: [
      "docTitle",
      "recipientHeading",
      "termsHeading",
      "metaQuotationNo",
      "metaIssueDate",
      "metaValidUntil",
      "metaRevision",
      "subject",
      "note",
      "closing",
    ],
  },
  {
    id: "columns",
    title: "Table columns",
    hint: "The seven column headers of the item table.",
    keys: [
      "columnNo",
      "columnDescription",
      "columnQty",
      "columnUoM",
      "columnUnitPrice",
      "columnAfterDisc",
      "columnTotal",
    ],
  },
  {
    id: "totals",
    title: "Totals",
    hint: "The four labels down the totals column.",
    keys: ["totalSubTotal", "totalDiscount", "totalPpn", "totalGrandTotal"],
  },
  {
    id: "terms",
    title: "Terms",
    hint: "The numbered sentences under the terms heading. Each fills its figures from the quotation.",
    keys: ["termsPayment", "termsValidity", "termsLeadTime", "termsIncoterm"],
  },
  {
    id: "verification",
    title: "Verification",
    hint: "The two captions beside the verification code.",
    keys: ["verifyScan", "verifyCode"],
  },
];

const FALLBACK_GROUP = {
  id: "other",
  title: "Other",
  hint: "Labels this version of the app does not group yet.",
};

export interface CompanyLabelGroup {
  id: string;
  title: string;
  hint: string;
  entries: CompanyLabelEntry[];
}

export function groupCompanyLabels(entries: CompanyLabelEntry[]): CompanyLabelGroup[] {
  const byGroup = new Map<string, CompanyLabelEntry[]>();
  const unknown: CompanyLabelEntry[] = [];
  for (const group of LABEL_GROUPS) byGroup.set(group.id, []);
  for (const entry of entries) {
    const owner = LABEL_GROUPS.find((group) => group.keys.includes(entry.Key));
    if (owner) byGroup.get(owner.id)?.push(entry);
    else unknown.push(entry);
  }
  const groups: CompanyLabelGroup[] = [];
  for (const group of LABEL_GROUPS) {
    const owned = byGroup.get(group.id) ?? [];
    if (owned.length === 0) continue;
    groups.push({ id: group.id, title: group.title, hint: group.hint, entries: owned });
  }
  if (unknown.length > 0) {
    groups.push({ ...FALLBACK_GROUP, entries: unknown });
  }
  return groups;
}

export function patchCompanyLabel(
  entries: CompanyLabelEntry[],
  key: string,
  value: string
): CompanyLabelEntry[] {
  return entries.map((entry) => (entry.Key === key ? { ...entry, Value: value } : entry));
}

export function companyLabelPayload(
  entries: CompanyLabelEntry[]
): { Key: string; Value: string }[] {
  return entries.map((entry) => ({ Key: entry.Key, Value: entry.Value }));
}

export function serializeCompanyLabels(entries: CompanyLabelEntry[]): string {
  return JSON.stringify(companyLabelPayload(entries));
}

export function placeholderTokens(entry: CompanyLabelEntry): string[] {
  const found: string[] = entry.Default.match(/\{[^}]*\}/g) ?? [];
  return found.filter((token, index) => found.indexOf(token) === index);
}

function allowedPlaceholderTokens(entries: CompanyLabelEntry[]): string[] {
  const tokens: string[] = [];
  for (const entry of entries) {
    if (!entry.Terms) continue;
    for (const token of placeholderTokens(entry)) {
      if (!tokens.includes(token)) tokens.push(token);
    }
  }
  return tokens;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function checkValue(entry: CompanyLabelEntry, value: string, allowed: string[]): string | null {
  if (byteLength(value) > entry.MaxLength) {
    return `label "${entry.Key}" is over ${entry.MaxLength} characters`;
  }
  if (value.includes("<") || value.includes(">")) {
    return `label "${entry.Key}" may not contain "<" or ">": it is printed as plain text`;
  }
  if (value.includes("{{")) {
    return `label "${entry.Key}" may not contain "{{": it is printed as plain text`;
  }
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) {
      return `label "${entry.Key}" may not contain control characters: it prints on one line`;
    }
  }
  if (!entry.Terms) return null;
  return checkPlaceholders(entry.Key, value, allowed);
}

function checkPlaceholders(key: string, value: string, allowed: string[]): string | null {
  const kept: string[] = [];
  let index = 0;
  while (index < value.length) {
    const char = value[index];
    if (char !== "{") {
      kept.push(char);
      index += 1;
      continue;
    }
    const end = value.indexOf("}", index);
    if (end < 0) {
      return `label "${key}" has an unclosed placeholder: use one of ${allowed.join(", ")}`;
    }
    const token = value.slice(index, end + 1);
    if (!allowed.includes(token)) {
      return `label "${key}" uses the unknown placeholder ${token}: use one of ${allowed.join(", ")}`;
    }
    index = end + 1;
  }
  if (kept.some((char) => char === "{" || char === "}")) {
    return `label "${key}" has a stray "{" or "}": use one of ${allowed.join(", ")}`;
  }
  return null;
}

export function validateCompanyLabelSet(entries: CompanyLabelEntry[]): Record<string, string> {
  const allowed = allowedPlaceholderTokens(entries);
  const invalid: Record<string, string> = {};
  for (const entry of entries) {
    const message = checkValue(entry, entry.Value, allowed);
    if (message !== null) invalid[entry.Key] = message;
  }
  return invalid;
}

export function companyLabelsRefusal(entries: CompanyLabelEntry[]): string | null {
  const invalidCount = Object.keys(validateCompanyLabelSet(entries)).length;
  if (invalidCount === 0) return null;
  return invalidCount === 1
    ? "One field is highlighted below and must be fixed before anything saves."
    : `${invalidCount} fields are highlighted below and must be fixed before anything saves.`;
}
