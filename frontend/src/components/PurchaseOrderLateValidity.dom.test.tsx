import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { POSourceAvailability } from "../poSelector";
import type { PurchaseOrderReviewDTO, PurchaseOrderSourceDTO } from "../poFinalize";
import type { PurchaseOrderDTO } from "../purchaseOrder";
import { lateValidityNoteError } from "../poLateValidity";
import { PurchaseOrderEditorPage } from "./PurchaseOrderEditor";
import { PurchaseOrderRepairPage } from "./PurchaseOrderRepair";

const {
  reviewMock,
  updateMock,
  finalizeMock,
  previewMock,
  linkMock,
  repairMock,
  loadSessionMock,
  saveSessionMock,
  documentStateMock,
} = vi.hoisted(() => ({
  reviewMock: vi.fn(),
  updateMock: vi.fn(),
  finalizeMock: vi.fn(),
  previewMock: vi.fn(),
  linkMock: vi.fn(),
  repairMock: vi.fn(),
  loadSessionMock: vi.fn(),
  saveSessionMock: vi.fn(),
  documentStateMock: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => ({
  GetPurchaseOrderReview: (...args: unknown[]) => reviewMock(...args),
  FinalizePurchaseOrder: (...args: unknown[]) => finalizeMock(...args),
  UpdatePurchaseOrderDraft: (...args: unknown[]) => updateMock(...args),
  PreviewPurchaseOrderDraftLink: (...args: unknown[]) => previewMock(...args),
  LinkPurchaseOrderDraftSource: (...args: unknown[]) => linkMock(...args),
  RepairPurchaseOrderSource: (...args: unknown[]) => repairMock(...args),
  AssignPurchaseOrderConfirmationNumber: vi.fn(),
  CreatePurchaseOrderBlankDraft: vi.fn(),
  CorrectPurchaseOrder: vi.fn(),
  LoadPOReconciliation: (...args: unknown[]) => loadSessionMock(...args),
  SavePOReconciliation: (...args: unknown[]) => saveSessionMock(...args),
  ListPOReconciliationSessions: vi.fn(async () => ({
    PurchaseOrderID: 0,
    POVersion: 0,
    Sessions: [],
  })),
  GetPurchaseOrderHistory: vi.fn(async () => []),
  GetPurchaseOrderDocumentState: (...args: unknown[]) => documentStateMock(...args),
  AttachPurchaseOrderDocument: vi.fn(),
  GetActivePurchaseOrderDocumentContent: vi.fn(),
  RemovePurchaseOrderDocument: vi.fn(),
}));

vi.mock("@backend/models", () => {
  class Input {
    constructor(source: Record<string, unknown>) {
      Object.assign(this, source);
    }
  }
  return {
    backend: {
      PurchaseOrderFinalizeInput: Input,
      PurchaseOrderUpdateInput: Input,
      PurchaseOrderItemInput: Input,
      PurchaseOrderDraftLinkInput: Input,
      PurchaseOrderCorrectionInput: Input,
      PurchaseOrderBlankCreateInput: Input,
      PurchaseOrderDocumentUploadInput: Input,
      PurchaseOrderSourceRepairInput: Input,
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const USD = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before" as const,
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

const ORDER: PurchaseOrderDTO = {
  PODate: null,
  RequestedDeliveryDate: null,
  UUID: "uuid-late-057",
  State: "draft",
  QuoteNumber: "1502260057",
  CustomerName: "PT. Late Buyer",
  BillingAddress: "Jl. Billing",
  DeliveryAddress: "Jl. Delivery",
  ShipToCode: "",
  ContactEmail: "",
  ContactPhone: "",
  PONumber: "PO-LATE-057",
  ReceivedDate: "2026-04-01",
  Incoterms: "CIF",
  Currency: "USD",
  TaxZone: "FTZ",
  TaxCategory: "",
  TaxType: "Goods",
  ServiceCategory: "",
  BusinessCategory: "OTHERS",
  AdjustmentReason: "",
  CreatedAt: "2026-04-01T10:00:00Z",
  UpdatedAt: "2026-04-01T10:00:00Z",
  Items: [
    {
      QuotationItemNo: 1,
      QuotationSubNo: null,
      LineNumber: 1,
      Description: "Widget",
      QuantityScaled: 20000,
      UoM: "Pc",
      UnitPriceMinor: 10000,
      DiscountEnabled: false,
      DiscountPercent: 0,
      GrossMinor: 20000,
      DiscountMinor: 0,
      NetMinor: 20000,
    },
  ],
  ID: 7,
  QuotationID: 12,
  SourceRevision: 1,
  CustomerID: 2,
  PaymentTerms: "45 days",
  DiscountPercent: 0,
  PpnBps: 0,
  SubtotalMinor: 20000,
  DiscountMinor: 0,
  PpnMinor: 0,
  AdjustmentMinor: 0,
  GrandTotalMinor: 20000,
  PrintedSubtotalMinor: 20000,
  PrintedDiscountMinor: 0,
  PrintedPpnMinor: 0,
  PrintedGrandTotalMinor: 20000,
  SourceState: "live",
  Version: 1,
};

const SOURCE: PurchaseOrderSourceDTO = {
  QuotationID: 12,
  RevisionNumber: 1,
  QuoteNumber: "1502260057",
  CustomerID: 2,
  CustomerName: "PT. Late Buyer",
  Currency: "USD",
  PaymentTerms: "45 days",
  Incoterms: "CIF",
  DiscountPercent: 0,
  PrintedSubtotalMinor: 20000,
  PrintedDiscountMinor: 0,
  PrintedPpnMinor: 0,
  PrintedGrandTotalMinor: 20000,
  Lines: [
    {
      QuotationItemNo: 1,
      QuotationSubNo: null,
      LineLabel: "1",
      Description: "Widget",
      UoM: "Pc",
      QuantityScaled: 20000,
      UnitPriceMinor: 10000,
      DiscountEnabled: false,
      DiscountPercent: 0,
    },
  ],
};

const REVIEW: PurchaseOrderReviewDTO = {
  Order: ORDER,
  DocumentState: "attached",
  Source: SOURCE,
};

const AVAILABILITY: POSourceAvailability = {
  quotationId: 12,
  revisionNumber: 1,
  latestRevision: 1,
  allBought: false,
  legacyHeaderDiscount: false,
  savedPoCount: 0,
  draftPoCount: 1,
  closed: false,
  closedAt: null,
  closedReason: "",
  validUntil: "2026-03-31",
  expiredUnclosed: true,
  items: [],
};

const NEVER_ORDER: PurchaseOrderDTO = {
  ...ORDER,
  UUID: "uuid-late-057-never",
  QuoteNumber: "",
  CustomerName: "",
  QuotationID: 0,
  SourceRevision: 0,
  SourceState: "never",
  SourceMissing: true,
  TaxZone: "FTZ",
  TaxType: "Goods",
  ServiceCategory: "",
  TaxCategory: "",
  Items: [
    {
      LineNumber: 1,
      Description: "Manual line",
      QuantityScaled: 10000,
      UoM: "Pc",
      UnitPriceMinor: 10000,
      DiscountEnabled: false,
      DiscountPercent: 0,
      LineKind: "extra",
      GrossMinor: 10000,
      DiscountMinor: 0,
      NetMinor: 10000,
    },
  ],
};

const NEVER_SOURCE: PurchaseOrderSourceDTO = {
  ...SOURCE,
  QuoteNumber: "1502260057",
  CustomerName: "PT. Late Buyer",
  Lines: [],
  PrintedSubtotalMinor: 0,
  PrintedGrandTotalMinor: 0,
};

const TAX = {
  TaxZone: "FTZ",
  TaxType: "Goods",
  ServiceCategory: "",
  TaxCategory: "",
  PpnBps: 0,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  reviewMock.mockReset();
  updateMock.mockReset();
  finalizeMock.mockReset();
  previewMock.mockReset();
  linkMock.mockReset();
  repairMock.mockReset();
  loadSessionMock.mockReset();
  saveSessionMock.mockReset();
  documentStateMock.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
  loadSessionMock.mockRejectedValue(new Error("no reconciliation recorded"));
  saveSessionMock.mockImplementation(async (_id: unknown, next: unknown) => next);
  documentStateMock.mockResolvedValue({ Document: null, Versions: [] });
  reviewMock.mockResolvedValue(REVIEW);
  updateMock.mockImplementation(async (input: Record<string, unknown>) => ({
    Order: {
      ...ORDER,
      PONumber: (input.PONumber as string | undefined) ?? ORDER.PONumber,
      Version: Number(input.ExpectedVersion ?? ORDER.Version) + 1,
    },
  }));
  previewMock.mockResolvedValue({
    Order: NEVER_ORDER,
    Source: NEVER_SOURCE,
    DocumentState: "none",
    DraftTax: TAX,
    SourceTax: TAX,
    TaxChoiceRequired: false,
    PastValidity: false,
    ValidUntil: null,
    DaysPastValidity: 0,
  });
  linkMock.mockResolvedValue({ Order: ORDER });
  finalizeMock.mockResolvedValue({
    Order: {
      ...ORDER,
      State: "saved",
      Version: ORDER.Version + 1,
      LateValidityAcceptedAt: "2026-04-02T03:00:00Z",
      LateValidityAcceptedBy: 1,
      LateValidityDaysPast: 1,
      LateValidityNote: "Finalized late",
      LateValidityReceivedDate: "2026-04-01",
      LateValidityValidUntil: "2026-03-31",
    },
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
  if (!found) throw new Error(`button ${label} not found`);
  return found;
}

function textButton(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label
  );
  if (!found) throw new Error(`no button reading ${label}`);
  return found;
}

function typeInto(label: string, value: string): void {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`
  );
  if (!input) throw new Error(`field ${label} not found`);
  const prototype =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function renderEditor(options: {
  order?: PurchaseOrderDTO;
  availability?: POSourceAvailability | null;
  pendingLinkTarget?: { quotationId: number; revisionNumber: number } | null;
  onLinked?: (order: PurchaseOrderDTO) => void;
  onSaved?: (order: PurchaseOrderDTO) => void;
}) {
  const onSaved = options.onSaved ?? vi.fn();
  const order = options.order ?? ORDER;
  act(() =>
    root.render(
      <PurchaseOrderEditorPage
        order={order}
        currency={USD}
        uomOptions={[{ value: "Pc", label: "Pc" }]}
        incotermOptions={[{ value: "CIF", label: "CIF" }]}
        onSaved={onSaved}
        onCancel={() => undefined}
        loadAvailability={
          options.order === undefined || order.SourceState !== "never"
            ? async () => options.availability ?? AVAILABILITY
            : undefined
        }
        pendingLinkTarget={options.pendingLinkTarget ?? null}
        onLinkTargetHandled={() => undefined}
        onLinked={options.onLinked}
      />
    )
  );
  return onSaved;
}

function renderRepair(options: {
  review: PurchaseOrderReviewDTO;
  onRepaired?: (order: PurchaseOrderDTO) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  act(() =>
    root.render(
      <PurchaseOrderRepairPage
        review={options.review}
        currency={USD}
        onCancel={() => undefined}
        onRepaired={options.onRepaired ?? (() => undefined)}
        onDirtyChange={options.onDirtyChange}
      />
    )
  );
  return flush();
}

function lateRepairReview(
  overrides: Partial<PurchaseOrderReviewDTO> = {}
): PurchaseOrderReviewDTO {
  return {
    ...REVIEW,
    Order: { ...ORDER, State: "saved" },
    PastValidity: true,
    ValidUntil: "2026-03-31",
    DaysPastValidity: 1,
    ...overrides,
  };
}

describe("late validity note validation (057)", () => {
  it("counts Unicode code points like the backend rune limit", () => {
    expect(lateValidityNoteError("😀".repeat(500))).toBeNull();
    expect(lateValidityNoteError("😀".repeat(501))).toBe(
      "Late validity note must be 500 characters or fewer."
    );
    expect(lateValidityNoteError(`  ${"é".repeat(500)}  `)).toBeNull();
    expect(lateValidityNoteError(`  ${"é".repeat(501)}  `)).toBe(
      "Late validity note must be 500 characters or fewer."
    );
  });
});

describe("PurchaseOrderEditor late validity soft warning (057)", () => {
  it("shows an amber warning, accepts past validity with a note, and hides or re-asks when the received date changes", async () => {
    updateMock.mockImplementation(async (input: Record<string, unknown>) => ({
      Order: {
        ...ORDER,
        Version: 2,
        LateValidityAcceptedAt: input.AcceptPastValidity
          ? "2026-04-02T03:00:00Z"
          : undefined,
        LateValidityAcceptedBy: input.AcceptPastValidity ? 1 : undefined,
        LateValidityDaysPast: input.AcceptPastValidity ? 1 : undefined,
        LateValidityNote: input.AcceptPastValidity ? input.LateValidityNote : "",
        LateValidityReceivedDate: input.AcceptPastValidity
          ? "2026-04-01"
          : undefined,
        LateValidityValidUntil: input.AcceptPastValidity
          ? "2026-03-31"
          : undefined,
      },
    }));
    renderEditor({});
    await flush();
    await flush();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(button("Accept past validity")).toBeTruthy();
    typeInto("Late validity note", "Customer sent PO late");
    act(() => button("Accept past validity").click());
    await flush();
    await flush();
    expect(updateMock).toHaveBeenCalledTimes(1);
    const payload = updateMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.AcceptPastValidity).toBe(true);
    expect(payload.LateValidityNote).toBe("Customer sent PO late");
    expect(document.body.textContent).toContain("Accepted past validity (+1d)");
    expect(document.body.textContent).toContain("Customer sent PO late");
    expect(document.querySelector('button[aria-label="Accept past validity"]')).toBeNull();

    typeInto("Received date", "2026-03-31");
    await flush();
    expect(document.body.textContent).not.toContain("Accepted past validity");
    expect(document.body.textContent).not.toContain("earlier than received date");

    typeInto("Received date", "2026-04-02");
    await flush();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-02) by 2 days."
    );
    expect(button("Accept past validity")).toBeTruthy();
  });

  it("handles a structured expiry result from saving the draft without a generic error", async () => {
    updateMock.mockResolvedValue({
      Expired: { ValidUntil: "2026-03-31", DaysPastValidity: 1 },
    });
    renderEditor({});
    await flush();
    act(() => button("Save draft").click());
    await flush();
    await flush();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(button("Accept past validity")).toBeTruthy();
    const poNumber = document.querySelector<HTMLInputElement>(
      'input[aria-label="Customer PO number"]'
    );
    expect(poNumber?.value).toBe("PO-LATE-057");
  });

  it("shows the confirmation warning and sends AcceptPastValidity with the note on Accept past validity & finalize", async () => {
    updateMock.mockResolvedValue({
      Expired: { ValidUntil: "2026-03-31", DaysPastValidity: 1 },
    });
    renderEditor({});
    await flush();
    act(() => button("Final Save").click());
    for (let index = 0; index < 6; index += 1) await flush();
    expect(document.body.textContent).toContain("Final save");
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(button("Accept past validity & finalize")).toBeTruthy();
    typeInto("Late validity note", "Finalized late");
    act(() => button("Accept past validity & finalize").click());
    await flush();
    await flush();
    expect(finalizeMock).toHaveBeenCalledTimes(1);
    const payload = finalizeMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.AcceptPastValidity).toBe(true);
    expect(payload.LateValidityNote).toBe("Finalized late");
  });

  it("keeps the confirmation warning when finalize returns a structured expiry", async () => {
    updateMock.mockResolvedValue({
      Expired: { ValidUntil: "2026-03-31", DaysPastValidity: 1 },
    });
    finalizeMock.mockResolvedValue({
      Expired: { ValidUntil: "2026-03-31", DaysPastValidity: 1 },
    });
    renderEditor({});
    await flush();
    act(() => button("Final Save").click());
    for (let index = 0; index < 6; index += 1) await flush();
    act(() => button("Accept past validity & finalize").click());
    await flush();
    expect(finalizeMock).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(document.body.textContent).not.toContain("The server answered without a saved record");
  });

  it("blocks the link on preview expiry until Accept past validity & link retries with acceptance", async () => {
    const draftOrder = { ...NEVER_ORDER, Version: 1 };
    updateMock.mockResolvedValue({
      Order: { ...draftOrder, Version: 2 },
    });
    previewMock.mockResolvedValue({
      Order: { ...draftOrder, Version: 2 },
      Source: NEVER_SOURCE,
      DocumentState: "none",
      DraftTax: TAX,
      SourceTax: TAX,
      TaxChoiceRequired: false,
      PastValidity: true,
      ValidUntil: "2026-03-31",
      DaysPastValidity: 1,
    });
    linkMock.mockResolvedValue({
      Order: {
        ...ORDER,
        Version: 3,
        LateValidityAcceptedAt: "2026-04-02T03:00:00Z",
        LateValidityAcceptedBy: 1,
        LateValidityDaysPast: 1,
        LateValidityNote: "Linked late",
        LateValidityReceivedDate: "2026-04-01",
        LateValidityValidUntil: "2026-03-31",
      },
    });
    renderEditor({
      order: draftOrder,
      pendingLinkTarget: { quotationId: 12, revisionNumber: 1 },
    });
    for (let index = 0; index < 5; index += 1) await flush();
    expect(previewMock).toHaveBeenCalledWith(7, 12, 1);
    expect(linkMock).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(button("Accept past validity & link")).toBeTruthy();
    typeInto("Late validity note", "Linked late");
    act(() => button("Accept past validity & link").click());
    for (let index = 0; index < 6; index += 1) await flush();
    expect(linkMock).toHaveBeenCalledTimes(1);
    const payload = linkMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.AcceptPastValidity).toBe(true);
    expect(payload.LateValidityNote).toBe("Linked late");
    expect(payload.TargetQuotationID).toBe(12);
    expect(payload.TargetRevisionNumber).toBe(1);
    expect(document.body.textContent).toContain("Accepted past validity (+1d)");
  });

  it("suppresses and refreshes the pending link late warning when the received date changes", async () => {
    const draftOrder = { ...NEVER_ORDER, Version: 1 };
    updateMock.mockResolvedValue({
      Order: { ...draftOrder, Version: 2 },
    });
    previewMock.mockResolvedValue({
      Order: { ...draftOrder, Version: 2 },
      Source: NEVER_SOURCE,
      DocumentState: "none",
      DraftTax: TAX,
      SourceTax: TAX,
      TaxChoiceRequired: false,
      PastValidity: true,
      ValidUntil: "2026-03-31",
      DaysPastValidity: 1,
    });
    renderEditor({
      order: draftOrder,
      pendingLinkTarget: { quotationId: 12, revisionNumber: 1 },
    });
    for (let index = 0; index < 5; index += 1) await flush();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(button("Accept past validity & link")).toBeTruthy();

    typeInto("Received date", "2026-03-31");
    await flush();
    expect(document.body.textContent).not.toContain("earlier than received date");
    expect(
      document.querySelector('button[aria-label="Accept past validity & link"]')
    ).toBeNull();

    typeInto("Received date", "2026-04-02");
    await flush();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-02) by 2 days."
    );
    expect(button("Accept past validity & link")).toBeTruthy();
  });

  it("blocks accepting past validity on the editor when the note exceeds 500 runes", async () => {
    renderEditor({});
    await flush();
    await flush();
    typeInto("Late validity note", "😀".repeat(501));
    await flush();
    expect(document.body.textContent).toContain(
      "Late validity note must be 500 characters or fewer."
    );
    expect(button("Accept past validity").disabled).toBe(true);
    expect(updateMock).not.toHaveBeenCalled();

    typeInto("Late validity note", "😀".repeat(500));
    await flush();
    expect(document.body.textContent).not.toContain(
      "Late validity note must be 500 characters or fewer."
    );
    expect(button("Accept past validity").disabled).toBe(false);
  });
});

describe("PurchaseOrderRepairPage late validity override (057)", () => {
  it("shows the warning in review and confirm and sends acceptance with the note", async () => {
    repairMock.mockResolvedValue({
      Order: {
        ...ORDER,
        State: "saved",
        Version: ORDER.Version + 1,
        LateValidityAcceptedAt: "2026-04-02T03:00:00Z",
        LateValidityDaysPast: 1,
        LateValidityNote: "Customer sent PO late",
        LateValidityReceivedDate: "2026-04-01",
        LateValidityValidUntil: "2026-03-31",
      },
    });
    const repaired: PurchaseOrderDTO[] = [];
    await renderRepair({
      review: lateRepairReview(),
      onRepaired: (order) => repaired.push(order),
    });
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    typeInto("Late validity note", "Customer sent PO late");
    act(() => button("Accept past validity").click());
    await flush();
    expect(document.body.textContent).toContain("Accepted past validity (+1d)");
    expect(document.body.textContent).toContain("Customer sent PO late");

    act(() => button("Continue to repair").click());
    await flush();
    expect(document.body.textContent).toContain("Confirm the source repair");
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    typeInto("Reason for repairing the source link", "wrong revision linked");
    act(() => button("Repair source link").click());
    await flush();
    expect(repairMock).toHaveBeenCalledTimes(1);
    const payload = repairMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.AcceptPastValidity).toBe(true);
    expect(payload.LateValidityNote).toBe("Customer sent PO late");
    expect(payload.Reason).toBe("wrong revision linked");
    expect(repaired).toHaveLength(1);
  });

  it("offers one-click accept past validity and repair on the confirmation step", async () => {
    repairMock.mockResolvedValue({
      Order: { ...ORDER, State: "saved", Version: ORDER.Version + 1 },
    });
    await renderRepair({ review: lateRepairReview() });
    act(() => button("Continue to repair").click());
    await flush();
    typeInto("Reason for repairing the source link", "wrong revision linked");
    expect(button("Accept past validity & repair").disabled).toBe(false);
    typeInto("Late validity note", "Accepted at repair");
    act(() => button("Accept past validity & repair").click());
    await flush();
    expect(repairMock).toHaveBeenCalledTimes(1);
    const payload = repairMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.AcceptPastValidity).toBe(true);
    expect(payload.LateValidityNote).toBe("Accepted at repair");
  });

  it("turns a structured expiry outcome into the accept warning instead of a dead error", async () => {
    repairMock.mockResolvedValueOnce({
      Expired: { ValidUntil: "2026-03-31", DaysPastValidity: 1 },
    });
    repairMock.mockResolvedValueOnce({
      Order: { ...ORDER, State: "saved", Version: ORDER.Version + 1 },
    });
    const repaired: PurchaseOrderDTO[] = [];
    await renderRepair({
      review: { ...REVIEW, Order: { ...ORDER, State: "saved" } },
      onRepaired: (order) => repaired.push(order),
    });
    act(() => button("Continue to repair").click());
    await flush();
    typeInto("Reason for repairing the source link", "wrong revision linked");
    act(() => button("Repair source link").click());
    await flush();
    await flush();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    expect(document.body.textContent).not.toContain(
      "This quotation has passed its validity date"
    );
    expect(button("Accept past validity & repair")).toBeTruthy();
    typeInto("Late validity note", "Accepted after expiry");
    act(() => button("Accept past validity & repair").click());
    await flush();
    await flush();
    expect(repairMock).toHaveBeenCalledTimes(2);
    const payload = repairMock.mock.calls[1][0] as Record<string, unknown>;
    expect(payload.AcceptPastValidity).toBe(true);
    expect(payload.LateValidityNote).toBe("Accepted after expiry");
    expect(repaired).toHaveLength(1);
  });

  it("resets acceptance state and refreshes days when the target revision or received date changes", async () => {
    await renderRepair({ review: lateRepairReview() });
    typeInto("Late validity note", "Late note");
    act(() => button("Accept past validity").click());
    await flush();
    expect(document.body.textContent).toContain("Accepted past validity (+1d)");

    await renderRepair({
      review: lateRepairReview({
        Source: { ...SOURCE, RevisionNumber: 2 },
      }),
    });
    expect(document.body.textContent).not.toContain("Accepted past validity");
    expect(button("Accept past validity")).toBeTruthy();

    act(() => button("Accept past validity").click());
    await flush();
    expect(document.body.textContent).toContain("Accepted past validity (+1d)");

    await renderRepair({
      review: lateRepairReview({
        Source: { ...SOURCE, RevisionNumber: 2 },
        Order: { ...ORDER, State: "saved", ReceivedDate: "2026-04-02" },
        DaysPastValidity: 2,
      }),
    });
    expect(document.body.textContent).not.toContain("Accepted past validity");
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-02) by 2 days."
    );
    expect(button("Accept past validity")).toBeTruthy();
  });

  it("blocks accept past validity and repair when the note exceeds 500 runes", async () => {
    await renderRepair({ review: lateRepairReview() });
    act(() => button("Continue to repair").click());
    await flush();
    typeInto("Reason for repairing the source link", "wrong revision linked");
    typeInto("Late validity note", "😀".repeat(501));
    await flush();
    expect(document.body.textContent).toContain(
      "Late validity note must be 500 characters or fewer."
    );
    expect(button("Accept past validity & repair").disabled).toBe(true);
    expect(repairMock).not.toHaveBeenCalled();
  });
});
