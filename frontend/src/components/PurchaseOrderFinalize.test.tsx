import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CurrencyInfo } from "../format";
import { evaluateReview, type PurchaseOrderSourceDTO } from "../poFinalize";
import {
  initialPurchaseOrderEditorState,
  buildPurchaseOrderUpdate,
  type PurchaseOrderDTO,
} from "../purchaseOrder";
import type { PurchaseOrderDocumentStateDTO } from "../purchaseOrderDocument";
import {
  PurchaseOrderDifferenceReviewView,
  PurchaseOrderFinalConfirmationView,
  PurchaseOrderSavedView,
} from "./PurchaseOrderFinalize";

const USD: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

function order(overrides: Partial<PurchaseOrderDTO> = {}): PurchaseOrderDTO {
  return {
    PODate: "2026-10-01",
    RequestedDeliveryDate: null,
    UUID: "uuid-471",
    State: "draft",
    QuoteNumber: "1502260042",
    CustomerName: "PT. Buyer",
    BillingAddress: "Jl. Billing",
    DeliveryAddress: "Jl. Delivery",
    ShipToCode: "SHIP-1",
    ContactEmail: "buyer@example.com",
    ContactPhone: "+62 21 555",
    PONumber: "PO-471",
    ReceivedDate: "2026-10-02",
    Version: 1,
    Incoterms: "CIF",
    Currency: "USD",
    TaxZone: "FTZ",
    TaxCategory: "",
    AdjustmentReason: "",
    CreatedAt: "2026-10-02T10:00:00Z",
    UpdatedAt: "2026-10-02T10:00:00Z",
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
      {
        QuotationItemNo: 3,
        QuotationSubNo: null,
        LineNumber: 2,
        Description: "Spare",
        QuantityScaled: 10000,
        UoM: "Lot",
        UnitPriceMinor: 5000,
        DiscountEnabled: true,
        DiscountPercent: 10,
        GrossMinor: 5000,
        DiscountMinor: 500,
        NetMinor: 4500,
      },
    ],
    ID: 7,
    QuotationID: 12,
    SourceRevision: 1,
    CustomerID: 2,
    PaymentTerms: "45 days",
    DiscountPercent: 0,
    PpnBps: 0,
    SubtotalMinor: 24500,
    DiscountMinor: 0,
    PpnMinor: 0,
    AdjustmentMinor: 0,
    GrandTotalMinor: 24500,
    PrintedSubtotalMinor: 24500,
    PrintedDiscountMinor: 0,
    PrintedPpnMinor: 0,
    PrintedGrandTotalMinor: 24500,
    ...overrides,
  };
}

const SOURCE: PurchaseOrderSourceDTO = {
  QuotationID: 12,
  RevisionNumber: 1,
  QuoteNumber: "1502260042",
  CustomerID: 2,
  CustomerName: "PT. Buyer",
  Currency: "USD",
  PaymentTerms: "45 days",
  Incoterms: "CIF",
  DiscountPercent: 0,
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
    {
      QuotationItemNo: 3,
      QuotationSubNo: null,
      LineLabel: "3",
      Description: "Spare",
      UoM: "Lot",
      QuantityScaled: 10000,
      UnitPriceMinor: 5000,
      DiscountEnabled: true,
      DiscountPercent: 10,
    },
  ],
  PrintedSubtotalMinor: 24500,
  PrintedDiscountMinor: 0,
  PrintedPpnMinor: 0,
  PrintedGrandTotalMinor: 24500,
};

function reviewState(overrides: Partial<PurchaseOrderDTO> = {}) {
  return initialPurchaseOrderEditorState(order(overrides), USD);
}

function reviewElement(
  state = reviewState({ PaymentTerms: "30 days" }),
  decisions: Record<string, "po" | "quotation"> = {},
  documentState: "none" | "attached" = "none"
) {
  return (
    <PurchaseOrderDifferenceReviewView
      state={state}
      source={SOURCE}
      currency={USD}
      quoteNumber="1502260042"
      documentState={documentState}
      decisions={decisions}
      acknowledgedMissing={[]}
      acknowledgedExtra={[]}
      onDecision={() => undefined}
      onToggleMissing={() => undefined}
      onToggleExtra={() => undefined}
      onMatchChange={() => undefined}
      onBack={() => undefined}
      onContinue={() => undefined}
    />
  );
}

function markup(element: ReactElement): string {
  return renderToString(element).replace(/<!-- -->/g, "");
}

function documentStateWith(attached: boolean): PurchaseOrderDocumentStateDTO {
  return {
    Document: attached
      ? {
          UUID: "doc-1",
          SHA256: "sha-1",
          ContentType: "application/pdf",
          OriginalFilename: "Customer PO.pdf",
          UploadedAt: "2026-10-21T10:00:00Z",
          ID: 1,
          PurchaseOrderID: 7,
          Version: 1,
          SizeBytes: 1536,
          UploadedBy: 4,
          Active: true,
        }
      : null,
    Versions: [],
  };
}

describe("PurchaseOrderDifferenceReviewView (issue #471)", () => {
  it("shows both choices for every difference with none preselected", () => {
    const html = markup(reviewElement());
    expect(html).toContain("Use PO entry for Payment terms");
    expect(html).toContain("Use Quotation for Payment terms");
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).toContain("Choose a side for each difference.");
  });

  it("marks the chosen side and enables Continue once every value is decided", () => {
    const html = markup(reviewElement(undefined, { "header:paymentTerms": "quotation" }));
    const quotationButton = html.match(
      /<button[^>]*aria-label="Use Quotation for Payment terms"[^>]*>/
    );
    expect(quotationButton?.[0]).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="Continue final save"');
    expect(html).toContain('aria-label="Back to entry"');
    expect(html).not.toMatch(/aria-label="Continue final save"[^>]*disabled/);
  });

  it("states the fixed currency basis and that no conversion happens", () => {
    const html = markup(reviewElement());
    expect(html).toContain("kept in USD");
    expect(html).toContain("does not convert between currencies");
  });

  it("shows missing and extra lines as explicit review items", () => {
    const base = order();
    const reversed = {
      ...base,
      Items: [
        { ...base.Items[0], QuotationItemNo: null, QuotationSubNo: null },
        base.Items[1],
        {
          ...base.Items[1],
          LineNumber: 3,
          QuotationItemNo: null,
          QuotationSubNo: null,
          Description: "Freight",
          UnitPriceMinor: 0,
          DiscountEnabled: false,
          DiscountPercent: 0,
        },
      ],
    };
    const html = markup(reviewElement(reviewState(reversed)));
    expect(html).toContain("Acknowledge omission of quotation line 1");
    expect(html).toContain("Acknowledge line 1 as extra");
    expect(html).toContain("Acknowledge line 3 as extra");
    expect(html).toContain("Line 1 quotation match");
    expect(html).toContain("Line 2 quotation match");
    expect(html).toContain("Line 3 quotation match");
    expect(html).toContain("Currently quotation line 3");
    expect(html).toContain("Quotation match");
  });

  it("treats an undecided difference as advisory evidence and keeps Continue enabled", () => {
    const html = markup(reviewElement());
    expect(html).not.toMatch(/aria-label="Continue final save"[^>]*disabled/);
    expect(html).not.toContain("still differs and needs a choice");
    expect(html).toContain(
      "Differences from the quotation (for reports — nothing to resolve)"
    );
    expect(html).toContain("Advisory evidence");
  });

  it("says the no-PDF confirmation follows this review", () => {
    const html = markup(reviewElement());
    expect(html).toContain("No customer PO PDF is attached");
    expect(html).toContain("not a business approval");
  });

  it("shows the attached branch without asking for the no-PDF confirmation", () => {
    const html = markup(reviewElement(undefined, {}, "attached"));
    expect(html).toContain("customer PO PDF is attached and stays with this record");
    expect(html).not.toContain("No customer PO PDF is attached");
  });
});

describe("PurchaseOrderFinalConfirmationView (issue #471)", () => {
  function confirmationElement(
    documentConfirmed: boolean,
    documentState = "none",
    state = reviewState(),
    stored: PurchaseOrderDTO = order(),
    assignConfirmation = false,
    saving = false,
    error: string | null = null
  ) {
    const evaluation = evaluateReview(state, SOURCE, USD, {}, [], []);
    const payload = buildPurchaseOrderUpdate(evaluation.applied, USD).input!;
    return (
      <PurchaseOrderFinalConfirmationView
        review={{ Order: stored, Source: SOURCE, DocumentState: documentState }}
        evaluation={evaluation}
        payload={payload}
        currency={USD}
        documentConfirmed={documentConfirmed}
        onToggleDocumentConfirmed={() => undefined}
        assignConfirmation={assignConfirmation}
        onToggleAssignConfirmation={() => undefined}
        onBack={() => undefined}
        onFinalSave={() => undefined}
        saving={saving}
        error={error}
      />
    );
  }

  it("shows the amber late validity banner with exact days, optional note and accept-and-finalize action", () => {
    const evaluation = evaluateReview(reviewState(), SOURCE, USD, {}, [], []);
    const payload = buildPurchaseOrderUpdate(evaluation.applied, USD).input!;
    const html = markup(
      <PurchaseOrderFinalConfirmationView
        review={{ Order: order(), Source: SOURCE, DocumentState: "attached" }}
        evaluation={evaluation}
        payload={payload}
        currency={USD}
        documentConfirmed
        onToggleDocumentConfirmed={() => undefined}
        assignConfirmation={false}
        onToggleAssignConfirmation={() => undefined}
        onBack={() => undefined}
        onFinalSave={() => undefined}
        saving={false}
        error={null}
        lateValidity={{ validUntil: "2026-03-31", daysPastValidity: 4 }}
        lateValidityAccepted={false}
        lateValidityNote="Customer sent PO late"
        onLateValidityNoteChange={() => undefined}
        onAcceptPastValidity={() => undefined}
      />
    );
    expect(html).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-10-02) by 4 days."
    );
    expect(html).toContain('aria-label="Late validity note"');
    expect(html).toContain("Customer sent PO late");
    expect(html).toContain('aria-label="Accept past validity &amp; finalize"');
    expect(html).not.toContain('aria-label="Final save"');
  });

  it("shows the accepted status without an accept button when already accepted", () => {
    const evaluation = evaluateReview(reviewState(), SOURCE, USD, {}, [], []);
    const payload = buildPurchaseOrderUpdate(evaluation.applied, USD).input!;
    const html = markup(
      <PurchaseOrderFinalConfirmationView
        review={{ Order: order(), Source: SOURCE, DocumentState: "attached" }}
        evaluation={evaluation}
        payload={payload}
        currency={USD}
        documentConfirmed
        onToggleDocumentConfirmed={() => undefined}
        assignConfirmation={false}
        onToggleAssignConfirmation={() => undefined}
        onBack={() => undefined}
        onFinalSave={() => undefined}
        saving={false}
        error={null}
        lateValidity={{ validUntil: "2026-03-31", daysPastValidity: 4 }}
        lateValidityAccepted
        lateValidityNote="Customer sent PO late"
        onLateValidityNoteChange={() => undefined}
        onAcceptPastValidity={() => undefined}
      />
    );
    expect(html).toContain("Accepted past validity (+4d)");
    expect(html).toContain("Customer sent PO late");
    expect(html).toContain('aria-label="Final save"');
    expect(html).not.toContain("Accept past validity &amp; finalize");
  });

  it("blocks accept past validity & finalize when the note exceeds 500 runes", () => {
    const evaluation = evaluateReview(reviewState(), SOURCE, USD, {}, [], []);
    const payload = buildPurchaseOrderUpdate(evaluation.applied, USD).input!;
    const html = markup(
      <PurchaseOrderFinalConfirmationView
        review={{ Order: order(), Source: SOURCE, DocumentState: "attached" }}
        evaluation={evaluation}
        payload={payload}
        currency={USD}
        documentConfirmed
        onToggleDocumentConfirmed={() => undefined}
        assignConfirmation={false}
        onToggleAssignConfirmation={() => undefined}
        onBack={() => undefined}
        onFinalSave={() => undefined}
        saving={false}
        error={null}
        lateValidity={{ validUntil: "2026-03-31", daysPastValidity: 4 }}
        lateValidityAccepted={false}
        lateValidityNote={"😀".repeat(501)}
        onLateValidityNoteChange={() => undefined}
        onAcceptPastValidity={() => undefined}
      />
    );
    expect(html).toContain(
      "Late validity note must be 500 characters or fewer."
    );
    expect(html).toMatch(
      /aria-label="Accept past validity &amp; finalize"[^>]*disabled/
    );
  });

  it("requires the no-PDF confirmation before Final save is enabled", () => {
    const html = markup(confirmationElement(false));
    expect(html).toContain("Confirm saving without the customer PDF");
    expect(html).toMatch(/aria-label="Final save"[^>]*disabled/);
    expect(html).not.toMatch(/aria-label="Confirm saving without the customer PDF"[^>]*checked/);

    const confirmed = markup(confirmationElement(true));
    expect(confirmed).toMatch(/aria-label="Confirm saving without the customer PDF"[^>]*checked/);
    expect(confirmed).not.toMatch(/aria-label="Final save"[^>]*disabled/);
  });

  it("says the missing PDF can be attached later from the saved record", () => {
    const html = markup(confirmationElement(false));
    expect(html).toContain(
      "attach it later from the saved record, without creating a correction"
    );
  });

  it("shows the Final Save handoff progress while saving", () => {
    const html = markup(
      confirmationElement(true, "attached", reviewState(), order(), false, true)
    );
    expect(html).toContain("Saving purchase order…");
    expect(html).toContain("animate-final-save-sweep");
  });

  it("does not ask for the confirmation in the attached-PDF branch", () => {
    const html = markup(confirmationElement(false, "attached"));
    expect(html).not.toContain("Confirm saving without the customer PDF");
    expect(html).toContain("attached customer PO PDF");
    expect(html).not.toMatch(/aria-label="Final save"[^>]*disabled/);
  });

  it("distinguishes finalized data readiness from approval", () => {
    const html = markup(confirmationElement(true));
    expect(html).toContain("It is not a business approval");
    expect(html).toContain("PO-471");
    expect(html).toContain("PT. Buyer");
  });

  it("confirms the applied editor values, not the stored record", () => {
    const stored = order({ PONumber: "PO-STORED", PaymentTerms: "45 days" });
    const html = markup(
      confirmationElement(
        true,
        "none",
        reviewState({ PONumber: "PO-EDITED", PaymentTerms: "30 days" }),
        stored
      )
    );
    expect(html).toContain("PO-EDITED");
    expect(html).not.toContain("PO-STORED");
    expect(html).toContain("30 days");
    expect(html).toContain("The details below are the values this save will store.");
  });

  it("offers the optional confirmation number unchecked and explains manual submission", () => {
    const defaultHtml = markup(confirmationElement(true));
    expect(defaultHtml).toContain('aria-label="Assign confirmation number"');
    expect(defaultHtml).not.toMatch(
      /aria-label="Assign confirmation number"[^>]*checked/
    );
    expect(defaultHtml).toContain("Not assigned");
    expect(defaultHtml).toContain("manual submission to the customer");
    expect(defaultHtml).toContain("Vera does not submit it");
    expect(defaultHtml).not.toContain("Submitted");

    const requested = markup(confirmationElement(true, "none", reviewState(), order(), true));
    expect(requested).toMatch(
      /aria-label="Assign confirmation number"[^>]*checked/
    );
    expect(requested).toContain("Assigned when saved");
  });

  it("mounts the customer view of the applied values", () => {
    const html = markup(confirmationElement(true));
    expect(html).toContain("Customer view");
    expect(html).toContain('aria-label="Print customer view"');
    expect(html).toContain("A presentation of the order as entered");
    expect(html).toContain("remains the evidence for this record");
    const card = html.toLowerCase();
    for (const word of ["cost", "margin", "variance", "quoted", "remaining"]) {
      expect(card).not.toContain(word);
    }
  });
});

describe("PurchaseOrderSavedView (issue #471)", () => {
  it("shows the saved purchase order with no editable control", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved", PdfAbsentConfirmed: true })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain("Saved");
    expect(html).toContain("not a business approval");
    expect(html).toContain("Corrections and the customer PO PDF are separate");
    expect(html).toContain("PO-471");
    expect(html).toContain("Widget");
    expect(html).toContain("Quotation 1");
    expect(html).toContain("No customer PO PDF attached");
    expect(html).toContain('aria-label="Customer PO PDF file"');
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('type="text"');
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain("Save draft");
    expect(html).not.toContain('aria-label="Final Save"');
    expect(html).not.toContain("Add line");
  });

  it("still shows the printed source totals beside the stored calculation", () => {
    const html = markup(
      <PurchaseOrderSavedView order={order({ State: "saved" })} currency={USD} onBack={() => undefined} />
    );
    expect(html).toContain("Printed on quotation revision 1");
    expect(html).toContain("Printed grand total");
  });

  it("shows Not assigned with a later Assign action, and no number input", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved" })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain("Confirmation number");
    expect(html).toContain("Not assigned");
    expect(html).toContain('aria-label="Assign confirmation number"');
    expect(html).toContain("Vera does not submit it");
    expect(html).not.toContain('aria-label="Copy confirmation number"');
    expect(html).not.toContain("ConfirmationNumber");
  });

  it("shows an issued confirmation number read-only with Copy", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({
          State: "saved",
          ConfirmationNumber: "2302260007",
          ConfirmationAssignedAt: "2026-10-21T09:00:00Z",
        })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain("2302260007");
    expect(html).toContain('aria-label="Copy confirmation number"');
    expect(html).not.toContain('aria-label="Assign confirmation number"');
    expect(html).not.toContain("Not assigned");
    expect(html).toContain("cannot be edited, cleared or regenerated");
  });

  it("shows the Accepted past validity pill, note and recorded detail on the saved record", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({
          State: "saved",
          LateValidityAcceptedAt: "2026-04-02T03:00:00Z",
          LateValidityAcceptedBy: 3,
          LateValidityDaysPast: 4,
          LateValidityNote: "Customer sent PO late",
          LateValidityReceivedDate: "2026-04-01",
          LateValidityValidUntil: "2026-03-31",
        })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain("Accepted past validity (+4d)");
    expect(html).toContain(
      'title="Accepted past validity (+4d) — Customer sent PO late"'
    );
    expect(html).toContain(
      'aria-label="Accepted past validity (+4d) — Customer sent PO late"'
    );
    expect(html).toContain("+4d · validity 2026-03-31 · received 2026-04-01 · Customer sent PO late");
  });

  it("mounts the customer view of the saved record", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved", PdfAbsentConfirmed: true })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain("Customer view");
    expect(html).toContain('aria-label="Print customer view"');
    expect(html).toContain("A presentation of the order as entered");
    const card = html.toLowerCase();
    for (const word of ["cost", "margin", "variance", "quoted", "remaining"]) {
      expect(card).not.toContain(word);
    }
  });
});

describe("PurchaseOrderSavedView customer PO PDF (#610)", () => {
  function saved(overrides: Partial<PurchaseOrderDTO> = {}) {
    return (
      <PurchaseOrderSavedView
        order={order({ State: "saved", ...overrides })}
        currency={USD}
        onBack={() => undefined}
        onCorrect={() => undefined}
        documentInitialState={documentStateWith(false)}
      />
    );
  }

  it("puts the PDF card beside the confirmation number, before the recorded details", () => {
    const html = markup(saved({ PdfAbsentConfirmed: true }));
    const rowStart = html.indexOf('data-testid="saved-top-row"');
    expect(rowStart).toBeGreaterThanOrEqual(0);
    const row = html.slice(rowStart, html.indexOf("Recorded details"));
    expect(row).toContain("Confirmation number");
    expect(row).toContain("Customer PO PDF");
    expect(html.indexOf("Customer PO PDF")).toBeLessThan(
      html.indexOf("Recorded details")
    );
    expect(html.indexOf("Customer PO PDF")).toBeLessThan(
      html.indexOf("Saved purchase order lines")
    );
  });

  it("shows PDF pending when the final save recorded the absence and nothing is attached", () => {
    const html = markup(saved({ PdfAbsentConfirmed: true }));
    expect(html).toMatch(/>PDF pending</);
    expect(html).not.toMatch(/>PDF attached</);
  });

  it("shows PDF attached when an active document exists", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved", PdfAbsentConfirmed: true })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={documentStateWith(true)}
      />
    );
    expect(html).toMatch(/>PDF attached</);
    expect(html).not.toMatch(/>PDF pending</);
    expect(html).toContain("Customer PO.pdf");
  });

  it("shows PDF pending when the known state has no active document", () => {
    const html = markup(saved());
    expect(html).toMatch(/>PDF pending</);
    expect(html).not.toMatch(/>PDF attached</);
  });

  it("shows PDF pending immediately from the recorded absence before the fetch", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved", PdfAbsentConfirmed: true })}
        currency={USD}
        onBack={() => undefined}
      />
    );
    expect(html).toMatch(/>PDF pending</);
  });

  it("shows no PDF status until the document state is known", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved", PdfAbsentConfirmed: false })}
        currency={USD}
        onBack={() => undefined}
      />
    );
    expect(html).not.toMatch(/>PDF pending</);
    expect(html).not.toMatch(/>PDF attached</);
  });

  it("says the absent PDF can be attached later without a correction", () => {
    const html = markup(saved({ PdfAbsentConfirmed: true }));
    expect(html).toContain("Attach it later; this does not create a correction.");
    expect(html).toContain("The final save recorded that the customer PO PDF was not available; attaching it later is allowed.");
  });

  it("separates value corrections from document changes in the banner", () => {
    const html = markup(saved({ PdfAbsentConfirmed: true }));
    expect(html).toContain("Corrections and the customer PO PDF are separate");
    expect(html).toContain("only a correction changes a PO value");
    expect(html).toContain("no correction is created");
  });

  it("links sending the confirmation number to attaching the customer PDF", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({
          State: "saved",
          ConfirmationNumber: "2302260007",
          ConfirmationAssignedAt: "2026-10-21T09:00:00Z",
        })}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={documentStateWith(false)}
      />
    );
    expect(html).toContain(
      "Send it to the customer with the customer PO PDF"
    );
  });

  it("names the value-editing action Correct values and says the PDF needs none", () => {
    const html = markup(saved({ PdfAbsentConfirmed: true }));
    expect(html).toContain('aria-label="Correct values"');
    expect(html).toContain(">Correct values<");
    expect(html).toContain("Correct values edits PO values only.");
    expect(html).toContain(
      "Attaching, replacing or removing the customer PO PDF does not need a correction"
    );
    expect(html).not.toContain('aria-label="Correct purchase order"');
  });
});

describe("PurchaseOrderSavedView source missing (issue #481)", () => {
  const missing = { SourceMissing: true, State: "saved" };

  it("keeps Saved and names the deleted source independently", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order(missing)}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain(">Saved<");
    expect(html).toContain(">Source missing<");
    expect(html).toContain("The quotation this purchase order followed was permanently deleted");
    expect(html).toContain("former quotation 1502260042 revision 1");
    expect(html).toContain("PO-471");
    expect(html).toContain("PT. Buyer");
    expect(html).toContain("Not assigned");
  });

  it("records the no-new-downstream-document rule without claiming it works", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order(missing)}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).toContain("No new Delivery Order or Invoice can be created from this purchase order until the source is linked.");
    expect(html).toContain("This release does not create Delivery Orders or Invoices.");
  });

  it("offers Link Quotation to an admin and no action to staff", () => {
    const admin = markup(
      <PurchaseOrderSavedView
        order={order(missing)}
        currency={USD}
        onBack={() => undefined}
        canRepairSource
        onRepairSource={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(admin).toContain('aria-label="Link Quotation"');
    expect(admin).not.toContain('aria-label="Repair source link"');
    expect(admin).toContain("Link a quotation to repair the source");

    const staff = markup(
      <PurchaseOrderSavedView
        order={order(missing)}
        currency={USD}
        onBack={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(staff).not.toContain('aria-label="Link Quotation"');
    expect(staff).not.toContain('aria-label="Repair source link"');
    expect(staff).toContain("An administrator can link a quotation");
  });

  it("keeps the live-source action wording when nothing is missing", () => {
    const html = markup(
      <PurchaseOrderSavedView
        order={order({ State: "saved" })}
        currency={USD}
        onBack={() => undefined}
        onCorrect={() => undefined}
        canRepairSource
        onRepairSource={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(html).not.toContain(">Source missing<");
    expect(html).not.toContain("No new Delivery Order or Invoice");
    expect(html).toContain('aria-label="Repair source link"');
    expect(html).toContain('aria-label="Correct values"');
  });

  it("does not offer a correction that the server would refuse while the source is missing", () => {
    const staff = markup(
      <PurchaseOrderSavedView
        order={order(missing)}
        currency={USD}
        onBack={() => undefined}
        onCorrect={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(staff).not.toContain('aria-label="Correct values"');

    const admin = markup(
      <PurchaseOrderSavedView
        order={order(missing)}
        currency={USD}
        onBack={() => undefined}
        onCorrect={() => undefined}
        canRepairSource
        onRepairSource={() => undefined}
        documentInitialState={{ Document: null, Versions: [] }}
      />
    );
    expect(admin).not.toContain('aria-label="Correct values"');
    expect(admin).toContain('aria-label="Link Quotation"');
  });
});

describe("PurchaseOrderSavedView split lines (#575)", () => {
  it("groups a split line and keeps its sub-sub lines", () => {
    const split = order({
      State: "saved",
      Items: [
        {
          QuotationItemNo: 2,
          QuotationSubNo: 1,
          LineNumber: 1,
          Description: "Mounting and cable termination",
          QuantityScaled: 10000,
          UoM: "Unit",
          UnitPriceMinor: 42000,
          DiscountEnabled: false,
          DiscountPercent: 0,
          GrossMinor: 42000,
          DiscountMinor: 0,
          NetMinor: 42000,
          GroupKey: "q:2",
          ParentDescription: "Mounting package",
          DescriptionLines: ["Cable tray"],
        },
        {
          QuotationItemNo: 2,
          QuotationSubNo: 2,
          LineNumber: 2,
          Description: "Cable termination and labelling",
          QuantityScaled: 10000,
          UoM: "Unit",
          UnitPriceMinor: 30000,
          DiscountEnabled: true,
          DiscountPercent: 5,
          GrossMinor: 30000,
          DiscountMinor: 1500,
          NetMinor: 28500,
          GroupKey: "q:2",
          ParentDescription: "Mounting package",
          DescriptionLines: ["Two technicians"],
        },
        {
          QuotationItemNo: 1,
          QuotationSubNo: null,
          LineNumber: 3,
          Description: "Widget",
          QuantityScaled: 10000,
          UoM: "Pc",
          UnitPriceMinor: 10000,
          DiscountEnabled: false,
          DiscountPercent: 0,
          GrossMinor: 10000,
          DiscountMinor: 0,
          NetMinor: 10000,
        },
      ],
    });
    const html = markup(
      <PurchaseOrderSavedView order={split} currency={USD} onBack={() => undefined} />
    );
    expect(html).toContain("Mounting package");
    expect(html).toContain("2 sub-items");
    expect(html).toContain("1.1");
    expect(html).toContain("1.2");
    expect(html).toContain("Cable tray");
    expect(html).toContain("Two technicians");
    expect(html).toContain("Widget");
    expect(html).not.toContain("Line 1 · Quotation 2");
  });
});

const SPLIT_REVIEW_ORDER = order({
  Items: [
    {
      QuotationItemNo: 2,
      QuotationSubNo: 1,
      LineNumber: 1,
      Description: "Mounting and cable termination",
      QuantityScaled: 10000,
      UoM: "Unit",
      UnitPriceMinor: 42000,
      DiscountEnabled: false,
      DiscountPercent: 0,
      GrossMinor: 42000,
      DiscountMinor: 0,
      NetMinor: 42000,
      GroupKey: "q:2",
      ParentDescription: "Mounting package",
      DescriptionLines: ["Cable tray"],
    },
    {
      QuotationItemNo: 2,
      QuotationSubNo: 2,
      LineNumber: 2,
      Description: "Cable termination and labelling",
      QuantityScaled: 10000,
      UoM: "Unit",
      UnitPriceMinor: 30000,
      DiscountEnabled: true,
      DiscountPercent: 5,
      GrossMinor: 30000,
      DiscountMinor: 1500,
      NetMinor: 28500,
      GroupKey: "q:2",
      ParentDescription: "Mounting package",
      DescriptionLines: ["Two technicians"],
    },
  ],
});

describe("PurchaseOrderDifferenceReviewView split lines (#575)", () => {
  it("groups the match cards under one parent heading", () => {
    const state = initialPurchaseOrderEditorState(SPLIT_REVIEW_ORDER, USD);
    const html = markup(reviewElement(state));
    expect(html).toContain("Mounting package");
    expect(html).toContain("2 sub-items");
    expect(html).toContain("Line 1.1: Mounting and cable termination");
    expect(html).toContain("Line 1.2: Cable termination and labelling");
  });

  it("keeps the flat line number in the receipt action labels", () => {
    const state = initialPurchaseOrderEditorState(SPLIT_REVIEW_ORDER, USD);
    const html = markup(
      <PurchaseOrderDifferenceReviewView
        state={state}
        source={SOURCE}
        currency={USD}
        quoteNumber="1502260042"
        documentState="none"
        decisions={{}}
        acknowledgedMissing={[]}
        acknowledgedExtra={[]}
        onDecision={() => undefined}
        onToggleMissing={() => undefined}
        onToggleExtra={() => undefined}
        onMatchChange={() => undefined}
        onBack={() => undefined}
        onContinue={() => undefined}
        hasSession
        onEditLine={() => undefined}
      />
    );
    expect(html).toContain("Line 1.1");
    expect(html).toContain("Line 1.2");
    expect(html).toContain('aria-label="Change match for line 1"');
    expect(html).toContain('aria-label="Change match for line 2"');
  });
});

function reviewWithMissingAndExtra() {
  const base = order();
  return reviewState({
    PaymentTerms: "30 days",
    Items: [
      base.Items[0],
      {
        ...base.Items[1],
        LineNumber: 3,
        QuotationItemNo: null,
        QuotationSubNo: null,
        Description: "Freight",
        UnitPriceMinor: 0,
        DiscountEnabled: false,
        DiscountPercent: 0,
      },
    ],
  });
}

describe("PurchaseOrderDifferenceReviewView two-sided diff (#582)", () => {
  it("labels the two sides and divides them", () => {
    const html = markup(reviewElement());
    expect(html).toContain("PO ENTRY");
    expect(html).toContain("QUOTATION");
    expect(html).toContain("≠");
    expect(html).toContain("↓");
    expect(html).toContain('data-side="po"');
    expect(html).toContain('data-side="quotation"');
  });

  it("summarizes differences, missing and extra lines above the rows", () => {
    const html = markup(reviewElement(reviewWithMissingAndExtra()));
    const summary =
      html.match(
        /<section[^>]*data-testid="po-diff-summary"[^]*?<\/section>/
      )?.[0] ?? "";
    expect(summary).toContain('data-differences="1"');
    expect(summary).toContain('data-missing="1"');
    expect(summary).toContain('data-extra="1"');
    expect(summary).toContain(">1</span> difference");
    expect(summary).toContain(">1</span> missing line");
    expect(summary).toContain(">1</span> extra line");
    expect(summary).toContain("PO entry");
    expect(summary).toContain("Quotation");
  });

  it("chips a changed value and marks an empty side with a dashed placeholder", () => {
    const html = markup(reviewElement(reviewState({ PaymentTerms: "" })));
    expect(html).toContain("Changed");
    expect(html).toContain("(empty)");
    expect(html).toContain('data-empty="true"');
  });

  it("marks only the chosen side as the one that will be used", () => {
    const html = markup(
      reviewElement(undefined, { "header:paymentTerms": "quotation" })
    );
    expect(html.match(/Will be used/g)).toHaveLength(1);
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('data-selected="false"');
  });

  it("shows matched, missing and extra rows in the line ledger", () => {
    const html = markup(reviewElement(reviewWithMissingAndExtra()));
    expect(html).toContain("Matched");
    expect(html).toContain("Missing");
    expect(html).toContain("Extra");
    expect(html).toContain("Acknowledge omission of quotation line 3");
    expect(html).toContain("Acknowledge line 2 as extra");
  });

  it("shows an ACKNOWLEDGED chip on a recorded acknowledgement", () => {
    const base = order();
    const state = reviewState({
      PaymentTerms: "30 days",
      Items: [base.Items[0]],
    });
    const html = markup(
      <PurchaseOrderDifferenceReviewView
        state={state}
        source={SOURCE}
        currency={USD}
        quoteNumber="1502260042"
        documentState="none"
        decisions={{ "header:paymentTerms": "po" }}
        acknowledgedMissing={["3"]}
        acknowledgedExtra={[]}
        onDecision={() => undefined}
        onToggleMissing={() => undefined}
        onToggleExtra={() => undefined}
        onMatchChange={() => undefined}
        onBack={() => undefined}
        onContinue={() => undefined}
      />
    );
    expect(html).toContain("ACKNOWLEDGED");
    expect(html).toContain("Quotation line 3: Spare");
  });
});
