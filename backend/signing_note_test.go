package backend

import (
	"crypto/ed25519"
	"strings"
	"testing"

	"vera-app/backend/store"
)

const noteCanonicalGolden = `VERA1:QUOTE
number: 15020005
revision: 00
recipient_name: Jesicha
recipient_company: PT. Infineon Technologies Batam
recipient_address: Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam
subject: Supply and install scrubber control system
incoterm: EXW
validity_days: 30
payment_term_days: 90
lead_time_days: 60
discount_percent: 5
issuer: PT Arcon Penta Persada
currency: IDR
item_count: 2
item_1: Scrubber control panel|2|Lot|120000|240000
item_2: Commissioning|1|Lot|50000|50000
subtotal: 290000
discount_amount: 14500
ppn_amount: 30305
grand_total: 305805`

const noteGoldenSource = "Delivery is ex-works.\n" +
	"- **Installation** by the customer\n" +
	"- Access *after* 09:00\n" +
	"1. Notify security\n" +
	"2. Log the visit"

const noteCanonicalGoldenWithNote = `VERA1:QUOTE
number: 15020005
revision: 00
recipient_name: Jesicha
recipient_company: PT. Infineon Technologies Batam
recipient_address: Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam
subject: Supply and install scrubber control system
incoterm: EXW
validity_days: 30
payment_term_days: 90
lead_time_days: 60
discount_percent: 5
issuer: PT Arcon Penta Persada
currency: IDR
note: "Delivery is ex-works.\n- **Installation** by the customer\n- Access *after* 09:00\n1. Notify security\n2. Log the visit"
item_count: 2
item_1: Scrubber control panel|2|Lot|120000|240000
item_2: Commissioning|1|Lot|50000|50000
subtotal: 290000
discount_amount: 14500
ppn_amount: 30305
grand_total: 305805`

func TestCanonicalOmitsAnAbsentNote(t *testing.T) {
	revision := testSignable()
	revision.Note = ""
	if got := string(CanonicalRevision(revision)); got != noteCanonicalGolden {
		t.Errorf("an empty note changed the canonical bytes:\n--- got ---\n%s\n--- want ---\n%s",
			got, noteCanonicalGolden)
	}
}

func TestCanonicalCarriesANoteBetweenCurrencyAndItemCount(t *testing.T) {
	revision := testSignable()
	revision.Note = noteGoldenSource
	if got := string(CanonicalRevision(revision)); got != noteCanonicalGoldenWithNote {
		t.Errorf("a note-bearing revision drifted:\n--- got ---\n%s\n--- want ---\n%s",
			got, noteCanonicalGoldenWithNote)
	}
}

func TestCanonicalNotePreservesStructure(t *testing.T) {
	key := ed25519.NewKeyFromSeed(make([]byte, ed25519.SeedSize))
	publicKey := key.Public().(ed25519.PublicKey)

	base := testSignable()
	base.Note = noteGoldenSource
	signature := SignCanonical(key, CanonicalRevision(base))

	mutations := map[string]string{
		"bullet marker":  strings.Replace(noteGoldenSource, "- **Installation**", "* **Installation**", 1),
		"line break":     strings.Replace(noteGoldenSource, "customer\n- Access", "customer - Access", 1),
		"italic marker":  strings.Replace(noteGoldenSource, "*after*", "after", 1),
		"bold marker":    strings.Replace(noteGoldenSource, "**Installation**", "*Installation*", 1),
		"numbered order": strings.Replace(noteGoldenSource, "2. Log the visit", "3. Log the visit", 1),
	}
	for name, mutatedSource := range mutations {
		t.Run(name, func(t *testing.T) {
			if mutatedSource == noteGoldenSource {
				t.Fatalf("the %s mutation did not change the source", name)
			}
			tampered := base
			tampered.Note = mutatedSource
			if VerifyCanonical(publicKey, CanonicalRevision(tampered), signature) {
				t.Errorf("changing the note's %s still verified: the formatting is not covered by the signature", name)
			}
		})
	}
}

func TestNoteBearingRevisionSignsAndVerifies(t *testing.T) {
	key := ed25519.NewKeyFromSeed(make([]byte, ed25519.SeedSize))
	publicKey := key.Public().(ed25519.PublicKey)

	revision := testSignable()
	revision.Note = noteGoldenSource
	signature := SignCanonical(key, CanonicalRevision(revision))
	if !VerifyCanonical(publicKey, CanonicalRevision(revision), signature) {
		t.Fatal("a genuine note-bearing revision failed verification")
	}

	tampered := revision
	tampered.Note = strings.Replace(noteGoldenSource, "Log the visit", "Log the delivery", 1)
	if VerifyCanonical(publicKey, CanonicalRevision(tampered), signature) {
		t.Error("a tampered note still verified: the note is not covered by the signature")
	}
}

func TestOldPrintedCodeStillVerifiesAfterTheNoteShips(t *testing.T) {
	key := ed25519.NewKeyFromSeed(make([]byte, ed25519.SeedSize))
	publicKey := key.Public().(ed25519.PublicKey)
	signature := SignCanonical(key, []byte(noteCanonicalGolden))

	revision := testSignable()
	revision.Note = ""
	if !VerifyCanonical(publicKey, CanonicalRevision(revision), signature) {
		t.Error("a code printed before the note existed no longer verifies")
	}
}

func TestSignableMappersAgreeOnNote(t *testing.T) {
	const note = "Delivery is ex-works.\n- **Installation** by the customer\n- Access *after* 09:00"
	data := QuotationData{
		QuoteNumber: "15020005", RevisionID: 1,
		RecipientName: "Jesicha", RecipientCompany: "PT. Infineon",
		RecipientAddress: "Batam", Subject: "Scope", Incoterm: "EXW",
		Validity: 30, PaymentTerm: 90, LeadTimeDays: 60, DiscountPercent: 5,
		CompanyName: "PT Arcon Penta Persada", Currency: "IDR", Note: note,
		SubTotal: 290000, DiscountAmount: 14500, PpnAmount: 30305, GrandTotal: 305805,
		Items: []QuotationItem{
			{Description: "Panel", Qty: 1, UoM: "Lot", UnitPrice: 240000, Total: 240000},
		},
	}
	evidence := store.RevisionEvidence{
		QuoteNumber: "15020005", RevisionNumber: 1,
		RecipientName: "Jesicha", RecipientCompany: "PT. Infineon",
		RecipientAddress: "Batam", Subject: "Scope", Incoterm: "EXW",
		ValidityDays: 30, PaymentTermDays: 90, LeadTimeDays: 60, DiscountPercent: 5,
		IssuerName: "PT Arcon Penta Persada", Currency: "IDR", Note: note,
		Subtotal: 290000, DiscountAmount: 14500, PpnAmount: 30305, GrandTotal: 305805,
		Items: []store.EvidenceItem{
			{Description: "Panel", Qty: 1, UoM: "Lot", UnitPrice: 240000, Total: 240000},
		},
	}
	fromData := string(CanonicalRevision(SignableFromData(data)))
	fromEvidence := string(CanonicalRevision(SignableFromEvidence(evidence)))
	if fromData != fromEvidence {
		t.Errorf("mappers disagree on the note:\n--- exported ---\n%s\n--- stored ---\n%s",
			fromData, fromEvidence)
	}
	want := "\nnote: \"Delivery is ex-works.\\n- **Installation** by the customer\\n- Access *after* 09:00\"\n"
	if !strings.Contains(fromData, want) {
		t.Errorf("neither mapper carried the JSON-escaped note source; want %q in:\n%s", want, fromData)
	}
}
