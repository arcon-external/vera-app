// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type {
  PurchaseOrderDraftLinkInput,
  PurchaseOrderDraftLinkPreviewDTO,
} from "../poDraftLink";
import {
  blankPurchaseOrderDraft,
  type PurchaseOrderDTO,
  type PurchaseOrderUpdateInput,
} from "../purchaseOrder";
import { usePurchaseOrderWorkspace } from "../poWorkspace";
import { PurchaseOrderWorkspacePage } from "./PurchaseOrderWorkspace";

// rc3 C1: the Editor tab opens the blank editor immediately. Opening creates
// nothing; the first Save draft (or link) creates once and adopts the returned
// id, so every later save updates that same row. Final Save on a blank draft
// blocks on the quotation link and focuses that control.

const {
  createMock,
  updateMock,
  previewMock,
  linkMock,
  documentStateMock,
  reviewMock,
} = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  previewMock: vi.fn(),
  linkMock: vi.fn(),
  documentStateMock: vi.fn(),
  reviewMock: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => ({
  CorrectPurchaseOrder: vi.fn(),
  CreatePurchaseOrderBlankDraft: (...args: unknown[]) => createMock(...args),
  FinalizePurchaseOrder: vi.fn(),
  GetActivePurchaseOrderDocumentContent: vi.fn(),
  GetPurchaseOrderDocumentState: (...args: unknown[]) => documentStateMock(...args),
  GetPurchaseOrderHistory: vi.fn(async () => []),
  GetPurchaseOrderReview: (...args: unknown[]) => reviewMock(...args),
  AttachPurchaseOrderDocument: vi.fn(),
  LinkPurchaseOrderDraftSource: (...args: unknown[]) => linkMock(...args),
  PreviewPurchaseOrderDraftLink: (...args: unknown[]) => previewMock(...args),
  RemovePurchaseOrderDocument: vi.fn(),
  UpdatePurchaseOrderDraft: (...args: unknown[]) => updateMock(...args),
}));

vi.mock("@backend/models", () => {
  class Input {
    constructor(source: Record<string, unknown>) {
      Object.assign(this, source);
    }
  }
  return {
    backend: {
      PurchaseOrderBlankCreateInput: Input,
      PurchaseOrderCorrectionInput: Input,
      PurchaseOrderDocumentUploadInput: Input,
      PurchaseOrderDraftLinkInput: Input,
      PurchaseOrderFinalizeInput: Input,
      PurchaseOrderItemInput: Input,
      PurchaseOrderUpdateInput: Input,
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const UOMS = [{ value: "Pc", label: "Pc" }];
const INCOTERMS = [{ value: "EXW", label: "EXW" }];

function blank(): PurchaseOrderDTO {
  return blankPurchaseOrderDraft({
    currency: "IDR",
    taxZone: "FTZ",
    taxType: "Goods",
    serviceCategory: "",
    receivedDate: "2026-10-22",
    incoterms: "EXW",
  });
}

function createdRow(): PurchaseOrderDTO {
  return blankPurchaseOrderDraft({
    currency: "IDR",
    taxZone: "FTZ",
    taxType: "Goods",
    serviceCategory: "",
    receivedDate: "2026-10-22",
    incoterms: "EXW",
  });
}

let created: PurchaseOrderDTO;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  createMock.mockReset();
  updateMock.mockReset();
  previewMock.mockReset();
  linkMock.mockReset();
  documentStateMock.mockReset();
  reviewMock.mockReset();
  documentStateMock.mockResolvedValue({ Document: null, Versions: [] });
  created = { ...createdRow(), ID: 41, UUID: "uuid-41", Version: 1 };
  createMock.mockImplementation(async () => {
    created = { ...created, Version: 1 };
    return created;
  });
  updateMock.mockImplementation(async (input: PurchaseOrderUpdateInput) => {
    created = {
      ...created,
      ID: input.ID,
      Version: input.ExpectedVersion + 1,
      PONumber: input.PONumber,
      PaymentTerms: input.PaymentTerms,
      Incoterms: input.Incoterms,
    };
    return { Order: created };
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function input(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no input labelled ${label}`);
  return found;
}

function type(label: string, value: string): void {
  const field = input(label);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function Harness({ onLinked }: { onLinked?: (order: PurchaseOrderDTO) => void }) {
  const workspace = usePurchaseOrderWorkspace();
  const [target, setTarget] = useState<{
    quotationId: number;
    revisionNumber: number;
  } | null>(null);
  return (
    <PurchaseOrderWorkspacePage
      workspace={workspace}
      currency={IDR}
      currencyOptions={[IDR]}
      uomOptions={UOMS}
      incotermOptions={INCOTERMS}
      tab="editor"
      blankDraft={blank()}
      onLinkQuotation={() => setTarget({ quotationId: 12, revisionNumber: 0 })}
      pendingLinkTarget={target}
      onLinkTargetHandled={() => setTarget(null)}
      onLinked={onLinked}
      onAdd={() => undefined}
      onOpen={() => undefined}
      isAdmin={false}
      onRepairSource={() => undefined}
      onSaved={() => undefined}
      onBack={() => undefined}
      onCancel={() => undefined}
      onDirtyChange={() => undefined}
      reconciliationTransport={{
        load: async () => {
          throw new Error("no reconciliation recorded");
        },
        save: async (_id, session) => session,
      }}
    />
  );
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(<Harness />);
  });
  await flush();
}

describe("blank-first PO editor (rc3 C1)", () => {
  it("opens the full blank editor and creates nothing until Save draft", async () => {
    await render();
    expect(document.querySelector('input[aria-label="Customer PO number"]')).not.toBeNull();
    expect(document.querySelector('h1')?.textContent).toBe("New purchase order");
    expect(createMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("creates once on the first Save draft and updates that row on the second", async () => {
    await render();
    type("Customer PO number", "FIRST-1");
    await flush();

    await act(async () => {
      button("Save draft").click();
    });
    await flush();
    await flush();
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock.mock.calls[0][0]).toMatchObject({
      TaxZone: "FTZ",
      TaxType: "Goods",
      ReceivedDate: "2026-10-22",
    });
    expect(updateMock).toHaveBeenCalledTimes(1);
    const first = updateMock.mock.calls[0][0] as PurchaseOrderUpdateInput;
    expect(first.ID).toBe(41);
    expect(first.ExpectedVersion).toBe(1);
    expect(first.PONumber).toBe("FIRST-1");
    expect(first.Items).toEqual([]);

    await act(async () => {
      button("Save draft").click();
    });
    await flush();
    await flush();
    // The blank editor remounted on the saved row (key 0 -> key 41); the
    // second save is an update against the version the first returned and
    // never creates another row.
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledTimes(2);
    const second = updateMock.mock.calls[1][0] as PurchaseOrderUpdateInput;
    expect(second.ID).toBe(41);
    expect(second.ExpectedVersion).toBe(2);
    expect(second.PONumber).toBe("FIRST-1");
  });

  it("blocks Final Save on a blank draft, names the link and focuses Link quotation", async () => {
    await render();
    // #749: a blocked click opens the checklist; its first item jumps to the link.
    await act(async () => {
      button("Final Save").click();
    });
    await flush();
    const item = document.querySelector<HTMLButtonElement>(
      '[data-final-save-item="open"]'
    );
    expect(item?.textContent).toBe("Link a quotation");
    await act(async () => {
      item!.click();
    });
    await flush();
    await flush();
    expect(createMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Link quotation"));
  });

  it("links from the blank editor and keeps the typed values", async () => {
    previewMock.mockResolvedValue({
      Order: created,
      Source: {
        QuotationID: 12,
        RevisionNumber: 0,
        QuoteNumber: "1502260001",
        CustomerID: 2,
        CustomerName: "PT. Source",
        Currency: "IDR",
        PaymentTerms: "50% advance",
        Incoterms: "EXW",
        DiscountPercent: 0,
        Lines: [],
        PrintedSubtotalMinor: 0,
        PrintedDiscountMinor: 0,
        PrintedPpnMinor: 0,
        PrintedGrandTotalMinor: 0,
      },
      DocumentState: "none",
      DraftTax: {
        TaxZone: "FTZ",
        TaxType: "Goods",
        ServiceCategory: "",
        TaxCategory: "",
        PpnBps: 0,
      },
      SourceTax: {
        TaxZone: "FTZ",
        TaxType: "Goods",
        ServiceCategory: "",
        TaxCategory: "",
        PpnBps: 0,
      },
      TaxChoiceRequired: false,
    } satisfies PurchaseOrderDraftLinkPreviewDTO);
    linkMock.mockImplementation(async (linkInput: PurchaseOrderDraftLinkInput) => {
      created = {
        ...created,
        Version: linkInput.ExpectedVersion + 1,
        SourceState: "live",
        SourceMissing: false,
        QuotationID: 12,
        SourceRevision: 0,
        QuoteNumber: "1502260001",
        CustomerName: "PT. Source",
        PONumber: "KEEP-LINK",
      };
      return { Order: created };
    });
    const linked: PurchaseOrderDTO[] = [];
    await act(async () => {
      root.render(<Harness onLinked={(order) => linked.push(order)} />);
    });
    await flush();
    type("Customer PO number", "KEEP-LINK");
    await flush();

    await act(async () => {
      button("Link quotation").click();
    });
    await flush();
    await flush();
    await flush();

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledTimes(1);
    const saved = updateMock.mock.calls[0][0] as PurchaseOrderUpdateInput;
    expect(saved.PONumber).toBe("KEEP-LINK");
    expect(previewMock).toHaveBeenCalledWith(41, 12, 0);
    expect(linkMock).toHaveBeenCalledTimes(1);
    const linkInput = linkMock.mock.calls[0][0] as PurchaseOrderDraftLinkInput;
    expect(linkInput.ID).toBe(41);
    expect(linkInput.ExpectedVersion).toBe(2);
    expect(linkInput.TaxChoice).toBe("keep");
    expect(linked).toHaveLength(1);
    expect(input("Customer PO number").value).toBe("KEEP-LINK");
    expect(document.body.textContent).toContain("1502260001");
  });
});
