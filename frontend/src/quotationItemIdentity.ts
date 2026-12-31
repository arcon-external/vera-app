import { backend } from "@backend/models";
import type { EditorItem } from "./components/ItemEditor";

export const UNNUMBERED = 0;

export function buildDescription(description: string, bullets: string[]): string {
  const parts = [description];
  for (const line of bullets) {
    parts.push("- " + line);
  }
  return parts.join("\n");
}

export function highestItemNo(items: readonly { no: number }[]): number {
  return items.reduce((highest, item) => Math.max(highest, item.no), 0);
}

export function nextItemNo(items: readonly { no: number }[]): number {
  return highestItemNo(items) + 1;
}

export function takeItemNo(counter: { next: number }): number {
  const no = Math.max(1, Math.trunc(counter.next));
  counter.next = no + 1;
  return no;
}

export function highestSubNo(subItems: readonly { no: number }[]): number {
  return subItems.reduce((highest, sub) => Math.max(highest, sub.no), 0);
}

export function nextSubNo(item: EditorItem): number {
  return Math.max(1, item.nextSubNo ?? 0, highestSubNo(item.subItems) + 1);
}

export function takeSubNos(
  item: EditorItem,
  count: number
): { nos: number[]; nextSubNo: number } {
  let no = nextSubNo(item);
  const nos: number[] = [];
  for (let i = 0; i < Math.max(0, Math.trunc(count)); i += 1) {
    nos.push(no);
    no += 1;
  }
  return { nos, nextSubNo: no };
}

export function numberMissingItems(items: readonly EditorItem[]): {
  items: EditorItem[];
  nextItemNo: number;
} {
  let itemNo = nextItemNo(items);
  const numbered = items.map((item) => {
    let nextSub = Math.max(1, item.nextSubNo ?? 0, highestSubNo(item.subItems) + 1);
    const subItems = item.subItems.map((sub) => {
      if (sub.no > UNNUMBERED) return sub;
      const numberedSub = { ...sub, no: nextSub };
      nextSub += 1;
      return numberedSub;
    });
    const no = item.no > UNNUMBERED ? item.no : itemNo;
    if (item.no <= UNNUMBERED) itemNo += 1;
    return { ...item, no, subItems, nextSubNo: nextSub };
  });
  return { items: numbered, nextItemNo: itemNo };
}

export function boughtLeafKey(itemNo: number, subNo = 0): string {
  return `${itemNo}:${subNo}`;
}

export function boughtQuantitiesByLeaf(
  items: readonly {
    quotationItemNo: number;
    quotationSubNo?: number | null;
    boughtQuantityScaled: number;
  }[]
): Map<string, number> {
  const bought = new Map<string, number>();
  for (const item of items) {
    if (item.boughtQuantityScaled <= 0) continue;
    bought.set(
      boughtLeafKey(item.quotationItemNo, item.quotationSubNo ?? 0),
      item.boughtQuantityScaled
    );
  }
  return bought;
}

export type NumberedQuotationSubItemInput = backend.QuotationSubItemInput & {
  No: number;
};
export type NumberedQuotationItemInput = Omit<
  backend.QuotationItemInput,
  "SubItems"
> & {
  No: number;
  SubItems: NumberedQuotationSubItemInput[];
};

function hasContent(item: EditorItem): boolean {
  return (
    item.description.trim() !== "" ||
    item.bullets.some((line) => line.trim() !== "") ||
    item.subItems.some((sub) => sub.description.trim() !== "")
  );
}

export function buildQuotationItemInputs(
  items: readonly EditorItem[],
  canonicalUnit: string
): NumberedQuotationItemInput[] {
  return items.filter(hasContent).map((item) => {
    const input =
      item.subItems.length === 0
        ? new backend.QuotationItemInput({
            Description: buildDescription(item.description, item.bullets),
            Qty: Number.parseInt(item.qty, 10) || 0,
            UoM: item.uom,
            UnitPrice: Number.parseInt(item.unitPrice, 10) || 0,
            MarginEnabled: item.marginEnabled,
            MarginPercent: Number.parseInt(item.marginPercent, 10) || 0,
            DiscountEnabled: item.discountEnabled,
            DiscountPercent: Number.parseInt(item.discountPercent, 10) || 0,
            SubItems: [],
            ShowSubPrices: false,
          })
        :
          new backend.QuotationItemInput({
            Description: item.description,
            Qty: 1,
            UoM: canonicalUnit,
            UnitPrice: 0,
            MarginEnabled: false,
            MarginPercent: 0,
            DiscountEnabled: false,
            DiscountPercent: 0,
            ShowSubPrices: item.showSubPrices,
            SubItems: item.subItems.map(
              (sub) =>
                new backend.QuotationSubItemInput({
                  Description: sub.description,
                  Qty: Number.parseInt(sub.qty, 10) || 0,
                  UoM: sub.uom,
                  UnitCost: Number.parseInt(sub.unitCost, 10) || 0,
                  MarginEnabled: sub.marginEnabled,
                  MarginPercent: Number.parseInt(sub.marginPercent, 10) || 0,
                  DiscountEnabled: sub.discountEnabled,
                  DiscountPercent: Number.parseInt(sub.discountPercent, 10) || 0,
                  SubSubItems: sub.bullets
                    .filter((line) => line.trim() !== "")
                    .map(
                      (line) =>
                        new backend.QuotationSubSubItemInput({
                          Description: line,
                        })
                    ),
                })
            ),
          });
    (input as unknown as { No: number }).No = item.no;
    input.SubItems.forEach((sub, index) => {
      (sub as unknown as { No: number }).No = item.subItems[index].no;
    });
    return input as unknown as NumberedQuotationItemInput;
  });
}
