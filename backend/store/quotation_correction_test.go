package store

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

func correctionOldDigest() string {
	return strings.Repeat("a", 64)
}

func correctionNewDigest() string {
	return strings.Repeat("c", 64)
}

func correctionSeedDraft(subject, signature string) RevisionDraft {
	keyID := ""
	digest := ""
	if signature != "" {
		keyID = "old-key"
		digest = correctionOldDigest()
	}
	return RevisionDraft{
		CustomerCode:     2,
		CustomerName:     "PT. Buyer",
		CustomerAddress:  "Jl. Buyer 1",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 1",
		Subject:          subject,
		Note:             "Original note",
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		LeadTimeYears:    1,
		LeadTimeMonths:   2,
		LeadTimeWeeks:    3,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		IssuerName:       "PT. Issuer",
		Signature:        signature,
		SigKeyID:         keyID,
		CanonicalSHA256:  digest,
		HTMLSnapshot:     "<html>seed snapshot</html>",
		Items: []RevisionItem{
			{
				ItemNo:                1,
				Description:           "Pump",
				Qty:                   2,
				UoM:                   "Pc",
				UnitPrice:             1000,
				MarginEnabled:         true,
				MarginPercent:         10,
				MarginAmount:          200,
				OriginalTotal:         2000,
				MarginalizedUnitPrice: 1100,
				MarginalizedTotal:     2200,
				ListUnitPrice:         1200,
				DiscountEnabled:       true,
				DiscountPercent:       5,
			},
			{
				ItemNo:                2,
				Description:           "Package",
				Qty:                   1,
				UoM:                   "Lot",
				UnitPrice:             500,
				MarginAmount:          100,
				OriginalTotal:         500,
				MarginalizedUnitPrice: 600,
				MarginalizedTotal:     600,
				ListUnitPrice:         600,
				ShowSubPrices:         true,
				SubItems: []RevisionSubItem{
					{
						SubNo:         1,
						Description:   "Install",
						Qty:           1,
						UoM:           "Unit",
						UnitCost:      400,
						UnitPrice:     450,
						MarginAmount:  50,
						Total:         450,
						ListUnitPrice: 450,
						SubSubItems: []RevisionSubSubItem{
							{SubSubNo: 1, Description: "Detail one"},
						},
					},
				},
			},
		},
		Totals: RevisionTotals{
			OriginalSubtotal:          2500,
			OriginalDiscount:          0,
			OriginalGrand:             2500,
			MarginalizedSubtotal:      2800,
			MarginalizedDiscount:      0,
			MarginalizedGrand:         2800,
			TaxAmount:                 0,
			MarginalizedGrandAfterTax: 2800,
			ProfitAmount:              300,
			NettProfit:                300,
			PpnAmount:                 0,
			CustomerGrandTotal:        2800,
		},
	}
}

func correctionNewDraft(old QuotationRecord) RevisionDraft {
	return RevisionDraft{
		QuoteNumber:      old.QuoteNumber,
		RevisionNumber:   old.RevisionNumber,
		CustomerCode:     2,
		CustomerName:     "PT. Buyer",
		CustomerAddress:  "Jl. Buyer 1",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 1",
		Subject:          "Corrected subject",
		Note:             "Corrected note",
		Incoterm:         "FOB",
		ValidityDays:     45,
		PaymentTermDays:  60,
		LeadTimeDays:     12,
		LeadTimeYears:    0,
		LeadTimeMonths:   4,
		LeadTimeWeeks:    0,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		IssuerName:       "PT. Issuer",
		Signature:        "new-signature",
		SigKeyID:         "new-key",
		CanonicalSHA256:  correctionNewDigest(),
		HTMLSnapshot:     "<html>corrected snapshot</html>",
		Items: []RevisionItem{
			{
				ItemNo:                1,
				Description:           "Corrected pump",
				Qty:                   3,
				UoM:                   "Pc",
				UnitPrice:             1200,
				MarginEnabled:         true,
				MarginPercent:         10,
				MarginAmount:          360,
				OriginalTotal:         3600,
				MarginalizedUnitPrice: 1320,
				MarginalizedTotal:     3960,
				ListUnitPrice:         1320,
			},
			{
				ItemNo:                2,
				Description:           "Revised package",
				Qty:                   1,
				UoM:                   "Lot",
				UnitPrice:             600,
				MarginAmount:          150,
				OriginalTotal:         600,
				MarginalizedUnitPrice: 750,
				MarginalizedTotal:     750,
				ListUnitPrice:         750,
				ShowSubPrices:         true,
				SubItems: []RevisionSubItem{
					{
						SubNo:         1,
						Description:   "Install revised",
						Qty:           2,
						UoM:           "Unit",
						UnitCost:      300,
						UnitPrice:     375,
						MarginAmount:  75,
						Total:         750,
						ListUnitPrice: 375,
						SubSubItems: []RevisionSubSubItem{
							{SubSubNo: 1, Description: "Revised detail"},
						},
					},
				},
			},
		},
		Totals: RevisionTotals{
			OriginalSubtotal:          4200,
			OriginalDiscount:          0,
			OriginalGrand:             4200,
			MarginalizedSubtotal:      4710,
			MarginalizedDiscount:      0,
			MarginalizedGrand:         4710,
			TaxAmount:                 0,
			MarginalizedGrandAfterTax: 4710,
			ProfitAmount:              510,
			NettProfit:                510,
			PpnAmount:                 0,
			CustomerGrandTotal:        4710,
		},
	}
}

func correctionInputFor(old QuotationRecord, actor AuthUser) RevisionCorrectionInput {
	return RevisionCorrectionInput{
		QuotationID:    old.ID,
		QuoteNumber:    old.QuoteNumber,
		RevisionNumber: old.RevisionNumber,
		ActorID:        actor.ID,
		Draft:          correctionNewDraft(old),
		SignOld: func(RevisionEvidence) (string, string, string) {
			return "legacy-signature", strings.Repeat("d", 64), "legacy-key"
		},
	}
}

func correctionSeedQuotation(t *testing.T, database *Store, subject, signature string) QuotationRecord {
	t.Helper()
	record, err := database.SaveRevision(testOrgCtx(t, database),
		correctionSeedDraft(subject, signature))
	if err != nil {
		t.Fatalf("seed correction quotation %q: %v", subject, err)
	}
	return record
}

func correctionRevisionID(t *testing.T, database *Store, quotationID int64, revision int16) int64 {
	t.Helper()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var id int64
	if err := pool.QueryRow(testOrgCtx(t, database), fmt.Sprintf(`
		SELECT id FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = $2`,
		database.configSchema()), quotationID, revision).Scan(&id); err != nil {
		t.Fatalf("read revision %d/%d: %v", quotationID, revision, err)
	}
	return id
}

func correctionOrgID(t *testing.T, database *Store, poID int64) string {
	t.Helper()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var orgID string
	if err := pool.QueryRow(testOrgCtx(t, database), fmt.Sprintf(`
		SELECT org_id::text FROM %s.purchase_orders WHERE id = $1`,
		database.configSchema()), poID).Scan(&orgID); err != nil {
		t.Fatalf("read purchase order %d org: %v", poID, err)
	}
	return orgID
}

func TestMigration058SupersededVerificationTable(t *testing.T) {
	database := openTestSchema(t, "vera_qc_058_migration")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	old := correctionSeedQuotation(t, database, "Migration source", "old-signature")
	result, err := database.CorrectRevision(ctx, correctionInputFor(old, user))
	if err != nil {
		t.Fatalf("correct revision: %v", err)
	}
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	schema := database.configSchema()
	var count int
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*) FROM %s.quotation_superseded_verifications
		WHERE short_id = $1 AND replaced_by_short_id = $2`,
		schema), old.ShortID, result.ShortID).Scan(&count); err != nil {
		t.Fatalf("read superseded row: %v", err)
	}
	if count != 1 {
		t.Fatalf("superseded rows = %d; want 1", count)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_superseded_verifications (
			org_id, short_id, quotation_id, revision_number, quote_number,
			recipient_name, recipient_company, recipient_address, subject, incoterm,
			validity_days, payment_term_days, lead_time_days, discount_percent, currency,
			issuer_name, subtotal, discount_amount, ppn_amount, grand_total, items,
			signature, sig_key_id, canonical_sha256, issued_at, replaced_by_short_id
		) SELECT org_id, short_id, quotation_id, revision_number, quote_number,
			recipient_name, recipient_company, recipient_address, subject, incoterm,
			validity_days, payment_term_days, lead_time_days, discount_percent, currency,
			issuer_name, subtotal, discount_amount, ppn_amount, grand_total, items,
			signature, sig_key_id, canonical_sha256, issued_at, replaced_by_short_id
		FROM %s.quotation_superseded_verifications WHERE short_id = $1`, schema, schema),
		old.ShortID); err == nil {
		t.Fatal("duplicate short_id was accepted")
	} else if !isSQLState(t, err, "23505") {
		t.Fatalf("duplicate short_id error = %v; want 23505", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_superseded_verifications SET items = '{}'::jsonb
		WHERE short_id = $1`, schema), old.ShortID); err == nil {
		t.Fatal("non-array items JSONB was accepted")
	} else if !isSQLState(t, err, "23514") {
		t.Fatalf("invalid items error = %v; want 23514", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.quotations WHERE id = $1`, schema), old.ID); err != nil {
		t.Fatalf("delete quotation: %v", err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*) FROM %s.quotation_superseded_verifications
		WHERE quotation_id = $1`, schema), old.ID).Scan(&count); err != nil {
		t.Fatalf("count after cascade: %v", err)
	}
	if count != 0 {
		t.Fatalf("superseded rows after quotation delete = %d; want 0", count)
	}
}

func TestMigration058UpgradeFrom056(t *testing.T) {
	database := po518Unmigrated(t, "vera_qc_058_upgrade")
	po518ApplyThrough(t, database, 56)
	ctx := context.Background()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	schema := database.configSchema()
	var exists bool
	if err := pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM information_schema.tables
			WHERE table_schema = $1 AND table_name = 'quotation_superseded_verifications')`,
		database.config.Schema).Scan(&exists); err != nil {
		t.Fatalf("check table before upgrade: %v", err)
	}
	if exists {
		t.Fatal("superseded table exists before migration 058")
	}
	if err := database.Migrate(ctx); err != nil {
		t.Fatalf("migrate 056 schema: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM information_schema.tables
			WHERE table_schema = $1 AND table_name = 'quotation_superseded_verifications')`,
		database.config.Schema).Scan(&exists); err != nil {
		t.Fatalf("check table after upgrade: %v", err)
	}
	if !exists {
		t.Fatal("superseded table missing after upgrade")
	}
	var applied int
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT COUNT(*) FROM %s.schema_migrations WHERE version IN (57, 58)`, schema)).Scan(&applied); err != nil {
		t.Fatalf("read migration versions: %v", err)
	}
	if applied != 2 {
		t.Fatalf("applied 57+58 migrations = %d; want 2", applied)
	}
}

func TestQuotationCorrectionHappyPathArchiveAndChain(t *testing.T) {
	database := openTestSchema(t, "vera_qc_happy")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	old := correctionSeedQuotation(t, database, "Original subject", "old-signature")
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	schema := database.configSchema()
	issuedAt := time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC)
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions SET created_at = $2
		WHERE quotation_id = $1 AND revision_number = 0`, schema), old.ID, issuedAt); err != nil {
		t.Fatalf("set original issue time: %v", err)
	}
	if err := database.AttachDocument(ctx, old.ID, old.RevisionNumber, []byte("old pdf"), "/tmp/old.pdf"); err != nil {
		t.Fatalf("attach old pdf: %v", err)
	}
	oldEvidence, err := database.GetRevisionEvidenceByShortID(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("read old evidence: %v", err)
	}
	before, err := database.GetQuotation(ctx, old.ID, nil)
	if err != nil {
		t.Fatalf("read detail before: %v", err)
	}
	if !before.CanCorrectSameRevision || before.SameRevisionCorrectionBlockedReason != "" {
		t.Errorf("before correction flags = %v / %q; want true and empty",
			before.CanCorrectSameRevision, before.SameRevisionCorrectionBlockedReason)
	}
	if before.IssuedAt != "2026-03-01" {
		t.Errorf("IssuedAt = %q; want 2026-03-01", before.IssuedAt)
	}
	if before.ValidUntil == nil || before.ValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Errorf("ValidUntil = %v; want 2026-03-31", before.ValidUntil)
	}
	var oldRowID, oldQuotationID int64
	var oldRevisionNumber int16
	var oldCreatedAt time.Time
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, quotation_id, revision_number, created_at
		FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = 0`, schema), old.ID).Scan(
		&oldRowID, &oldQuotationID, &oldRevisionNumber, &oldCreatedAt); err != nil {
		t.Fatalf("read old revision identity: %v", err)
	}

	signOldCalled := false
	input := correctionInputFor(old, user)
	input.Reason = "  Fix transposed unit price  "
	input.SignOld = func(RevisionEvidence) (string, string, string) {
		signOldCalled = true
		return "should-not-run", strings.Repeat("f", 64), "unused-key"
	}
	result, err := database.CorrectRevision(ctx, input)
	if err != nil {
		t.Fatalf("correct revision: %v", err)
	}
	if signOldCalled {
		t.Error("SignOld ran on an already signed revision")
	}
	if result.QuotationID != old.ID || result.QuoteNumber != old.QuoteNumber ||
		result.RevisionNumber != old.RevisionNumber {
		t.Errorf("result identity = %d/%s/%d; want %d/%s/%d",
			result.QuotationID, result.QuoteNumber, result.RevisionNumber,
			old.ID, old.QuoteNumber, old.RevisionNumber)
	}
	if result.GrandTotal != 4710 {
		t.Errorf("result grand total = %d; want 4710", result.GrandTotal)
	}
	if !result.CreatedAt.Equal(issuedAt) {
		t.Errorf("result created at = %v; want %v", result.CreatedAt, issuedAt)
	}
	if len(result.ShortID) != 16 || !validCorrectedShortID(result.ShortID) || result.ShortID == old.ShortID {
		t.Errorf("new short id = %q; want fresh 16 lowercase hex distinct from %q",
			result.ShortID, old.ShortID)
	}
	var (
		rowID, quotationID int64
		revisionNumber     int16
		createdAt          time.Time
		shortID            string
		subject            string
		validityDays       int16
		paymentTermDays    int16
		leadTimeDays       int16
		leadTimeMonths     int16
		incoterm           string
		note               string
		signature          string
		sigKeyID           string
		canonicalSHA256    string
		issuerName         string
		currency           string
		recipientCompany   string
	)
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, quotation_id, revision_number, created_at, short_id, subject,
		       validity_days, payment_term_days, lead_time_days, lead_time_months,
		       incoterm, note, signature, sig_key_id, canonical_sha256,
		       issuer_name, currency, recipient_company
		FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = 0`, schema), old.ID).Scan(
		&rowID, &quotationID, &revisionNumber, &createdAt, &shortID, &subject,
		&validityDays, &paymentTermDays, &leadTimeDays, &leadTimeMonths,
		&incoterm, &note, &signature, &sigKeyID, &canonicalSHA256,
		&issuerName, &currency, &recipientCompany); err != nil {
		t.Fatalf("read corrected revision: %v", err)
	}
	if rowID != oldRowID || quotationID != oldQuotationID ||
		revisionNumber != oldRevisionNumber || !createdAt.Equal(oldCreatedAt) {
		t.Errorf("identity changed: id %d/%d, quotation %d/%d, revision %d/%d, created %v/%v",
			rowID, oldRowID, quotationID, oldQuotationID, revisionNumber,
			oldRevisionNumber, createdAt, oldCreatedAt)
	}
	if shortID != result.ShortID || subject != "Corrected subject" ||
		validityDays != 45 || paymentTermDays != 60 || leadTimeDays != 12 ||
		leadTimeMonths != 4 || incoterm != "FOB" || note != "Corrected note" ||
		signature != "new-signature" || sigKeyID != "new-key" ||
		canonicalSHA256 != correctionNewDigest() || issuerName != "PT. Issuer" ||
		currency != "USD" || recipientCompany != "PT. Buyer" {
		t.Errorf("corrected columns = short %q subject %q validity %d payment %d lead %d/%d incoterm %q note %q sig %q key %q digest %q issuer %q currency %q company %q",
			shortID, subject, validityDays, paymentTermDays, leadTimeDays,
			leadTimeMonths, incoterm, note, signature, sigKeyID, canonicalSHA256,
			issuerName, currency, recipientCompany)
	}
	after, err := database.GetQuotation(ctx, old.ID, nil)
	if err != nil {
		t.Fatalf("read detail after: %v", err)
	}
	if after.IssuedAt != "2026-03-01" {
		t.Errorf("IssuedAt after correction = %q; want 2026-03-01", after.IssuedAt)
	}
	if after.ValidUntil == nil || after.ValidUntil.Format("2006-01-02") != "2026-04-15" {
		t.Errorf("ValidUntil after correction = %v; want 2026-04-15", after.ValidUntil)
	}
	if !after.CanCorrectSameRevision || after.SameRevisionCorrectionBlockedReason != "" {
		t.Errorf("after correction flags = %v/%q; want true and empty",
			after.CanCorrectSameRevision, after.SameRevisionCorrectionBlockedReason)
	}
	if after.Subject != "Corrected subject" || after.HTMLSnapshot != "<html>corrected snapshot</html>" {
		t.Errorf("detail content not updated: subject %q snapshot %q",
			after.Subject, after.HTMLSnapshot)
	}
	if after.HasDocument || len(after.PDFData) != 0 || after.PDFPath != "" {
		t.Errorf("corrected revision kept old pdf: has %v, data %d bytes, path %q",
			after.HasDocument, len(after.PDFData), after.PDFPath)
	}
	if after.Totals.CustomerGrandTotal != 4710 || after.Totals.MarginalizedGrand != 4710 {
		t.Errorf("totals after correction = %+v; want grand 4710", after.Totals)
	}
	if len(after.Items) != 2 {
		t.Fatalf("items after correction = %d; want 2", len(after.Items))
	}
	if after.Items[0].Description != "Corrected pump" || after.Items[0].Qty != 3 ||
		after.Items[0].MarginalizedUnitPrice != 1320 || after.Items[0].DiscountEnabled {
		t.Errorf("item 1 after correction = %+v", after.Items[0])
	}
	if len(after.Items[1].SubItems) != 1 {
		t.Fatalf("item 2 subs = %d; want 1", len(after.Items[1].SubItems))
	}
	sub := after.Items[1].SubItems[0]
	if sub.Description != "Install revised" || sub.Qty != 2 || sub.Total != 750 ||
		len(sub.SubSubItems) != 1 || sub.SubSubItems[0].Description != "Revised detail" {
		t.Errorf("item 2 sub after correction = %+v", sub)
	}
	var childCount int
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*) FROM %s.quotation_revision_sub_sub_items ss
		JOIN %s.quotation_revision_sub_items s ON s.id = ss.revision_sub_item_id
		JOIN %s.quotation_revision_items i ON i.id = s.revision_item_id
		WHERE i.revision_id = $1`, schema, schema, schema), oldRowID).Scan(&childCount); err != nil {
		t.Fatalf("count child details: %v", err)
	}
	if childCount != 1 {
		t.Errorf("sub-item detail rows = %d; want 1", childCount)
	}
	var docHTML, docSHA string
	var pdfData []byte
	var pdfPath *string
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT html_snapshot, sha256, pdf_data, pdf_path
		FROM %s.quotation_documents WHERE revision_id = $1`, schema), oldRowID).Scan(
		&docHTML, &docSHA, &pdfData, &pdfPath); err != nil {
		t.Fatalf("read corrected document: %v", err)
	}
	emptyHash := sha256.Sum256(nil)
	if docHTML != "<html>corrected snapshot</html>" ||
		docSHA != hex.EncodeToString(emptyHash[:]) || pdfData != nil || pdfPath != nil {
		t.Errorf("corrected document = html %q sha %q pdf %d bytes path %v",
			docHTML, docSHA, len(pdfData), pdfPath)
	}
	revisions, err := database.ListRevisionNumbers(ctx, old.ID)
	if err != nil {
		t.Fatalf("list revisions: %v", err)
	}
	if len(revisions) != 1 || revisions[0] != 0 {
		t.Errorf("revisions after correction = %v; want [0]", revisions)
	}
	if _, err := database.GetRevisionEvidenceByShortID(ctx, old.ShortID); err == nil {
		t.Error("old short id still resolved as a current revision")
	}
	superseded, err := database.GetSupersededRevisionEvidenceByShortID(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("read superseded evidence: %v", err)
	}
	if !reflect.DeepEqual(superseded.RevisionEvidence, oldEvidence) {
		t.Errorf("superseded evidence differs:\n got %+v\nwant %+v",
			superseded.RevisionEvidence, oldEvidence)
	}
	if superseded.SupersededBy == nil || *superseded.SupersededBy != user.ID ||
		superseded.SupersededByName != "PO Staff" ||
		superseded.ReplacedByShortID != result.ShortID ||
		superseded.Reason != "Fix transposed unit price" ||
		superseded.SupersededAt.IsZero() {
		t.Errorf("superseded metadata = %+v; want actor/name/replaced/reason/timestamp",
			superseded)
	}

	secondDraft := correctionNewDraft(after)
	secondDraft.Subject = "Second corrected subject"
	secondDraft.Signature = "second-signature"
	secondDraft.SigKeyID = "second-key"
	secondDraft.CanonicalSHA256 = strings.Repeat("e", 64)
	secondDraft.HTMLSnapshot = "<html>second corrected snapshot</html>"
	secondInput := correctionInputFor(old, user)
	secondInput.Draft = secondDraft
	secondInput.Reason = ""
	second, err := database.CorrectRevision(ctx, secondInput)
	if err != nil {
		t.Fatalf("second correction: %v", err)
	}
	if second.ShortID == result.ShortID || second.ShortID == old.ShortID {
		t.Errorf("second short id %q collided with chain %q or %q",
			second.ShortID, result.ShortID, old.ShortID)
	}
	firstArchived, err := database.GetSupersededRevisionEvidenceByShortID(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("read first archived row: %v", err)
	}
	if firstArchived.ReplacedByShortID != result.ShortID {
		t.Errorf("first archived replaced_by = %q; want %q",
			firstArchived.ReplacedByShortID, result.ShortID)
	}
	secondArchived, err := database.GetSupersededRevisionEvidenceByShortID(ctx, result.ShortID)
	if err != nil {
		t.Fatalf("read second archived row: %v", err)
	}
	if secondArchived.ReplacedByShortID != second.ShortID ||
		secondArchived.Reason != correctionReasonDefault ||
		secondArchived.Subject != "Corrected subject" {
		t.Errorf("second archived row = replaced %q reason %q subject %q",
			secondArchived.ReplacedByShortID, secondArchived.Reason, secondArchived.Subject)
	}
	finalDetail, err := database.GetQuotation(ctx, old.ID, nil)
	if err != nil {
		t.Fatalf("read final detail: %v", err)
	}
	if finalDetail.Subject != "Second corrected subject" ||
		finalDetail.HTMLSnapshot != "<html>second corrected snapshot</html>" {
		t.Errorf("final detail = subject %q snapshot %q",
			finalDetail.Subject, finalDetail.HTMLSnapshot)
	}
}

func TestQuotationCorrectionLegacyUnsignedSignsOldSnapshot(t *testing.T) {
	database := openTestSchema(t, "vera_qc_legacy_unsigned")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	old := correctionSeedQuotation(t, database, "Legacy unsigned", "")
	oldEvidence, err := database.GetRevisionEvidenceByShortID(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("read old unsigned evidence: %v", err)
	}
	if oldEvidence.Signature != "" {
		t.Fatalf("legacy fixture has signature %q; want empty", oldEvidence.Signature)
	}
	input := correctionInputFor(old, user)
	result, err := database.CorrectRevision(ctx, input)
	if err != nil {
		t.Fatalf("correct legacy unsigned revision: %v", err)
	}
	archived, err := database.GetSupersededRevisionEvidenceByShortID(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("read archived legacy row: %v", err)
	}
	if archived.Signature != "legacy-signature" ||
		archived.SigKeyID != "legacy-key" ||
		archived.CanonicalSHA256 != strings.Repeat("d", 64) {
		t.Errorf("archived signature = %q/%q/%q; want callback values",
			archived.Signature, archived.SigKeyID, archived.CanonicalSHA256)
	}
	if archived.ReplacedByShortID != result.ShortID {
		t.Errorf("archived replaced_by = %q; want %q", archived.ReplacedByShortID, result.ShortID)
	}
	if archived.CreatedAt.IsZero() || archived.ItemCount != len(oldEvidence.Items) {
		t.Errorf("archived legacy snapshot = created %v count %d",
			archived.CreatedAt, archived.ItemCount)
	}
	unsignedAgain := correctionSeedQuotation(t, database, "Legacy unsigned nil callback", "")
	nilInput := correctionInputFor(unsignedAgain, user)
	nilInput.SignOld = nil
	if _, err := database.CorrectRevision(ctx, nilInput); !errors.Is(err, ErrQuotationCorrectionSigningUnavailable) {
		t.Fatalf("nil SignOld error = %v; want ErrQuotationCorrectionSigningUnavailable", err)
	}
}

func TestQuotationCorrectionGuards(t *testing.T) {
	t.Run("missing quotation", func(t *testing.T) {
		database := openTestSchema(t, "vera_qc_guard_missing_q")
		user := poTestUser(t, database)
		old := correctionSeedQuotation(t, database, "Missing quotation", "old-signature")
		input := correctionInputFor(old, user)
		input.QuotationID = old.ID + 999999
		if _, err := database.CorrectRevision(testOrgCtx(t, database), input); !errors.Is(err, ErrPOSourceNotFound) {
			t.Fatalf("missing quotation error = %v; want ErrPOSourceNotFound", err)
		}
	})
	t.Run("missing revision", func(t *testing.T) {
		database := openTestSchema(t, "vera_qc_guard_missing_r")
		user := poTestUser(t, database)
		old := correctionSeedQuotation(t, database, "Missing revision", "old-signature")
		input := correctionInputFor(old, user)
		input.RevisionNumber = 9
		if _, err := database.CorrectRevision(testOrgCtx(t, database), input); !errors.Is(err, ErrQuotationRevisionNotFound) {
			t.Fatalf("missing revision error = %v; want ErrQuotationRevisionNotFound", err)
		}
	})
	t.Run("closed", func(t *testing.T) {
		database := openTestSchema(t, "vera_qc_guard_closed")
		ctx := poContext(t, database)
		user := poTestUser(t, database)
		admin := poRepairAdmin(t, database)
		old := correctionSeedQuotation(t, database, "Closed", "old-signature")
		if _, err := database.CloseQuotation(ctx, old.ID, "customer cancelled", admin.ID); err != nil {
			t.Fatalf("close quotation: %v", err)
		}
		closedInput := correctionInputFor(old, user)
		closedInput.Reason = strings.Repeat("界", 501)
		if _, err := database.CorrectRevision(ctx, closedInput); !errors.Is(err, ErrQuotationClosed) {
			t.Fatalf("closed correction error = %v; want ErrQuotationClosed", err)
		}
	})
	t.Run("older revision", func(t *testing.T) {
		database := openTestSchema(t, "vera_qc_guard_older")
		ctx := poContext(t, database)
		user := poTestUser(t, database)
		first := correctionSeedQuotation(t, database, "First", "old-signature")
		secondDraft := correctionNewDraft(first)
		secondDraft.QuoteNumber = first.QuoteNumber
		secondDraft.RevisionNumber = 1
		if _, err := database.SaveRevision(ctx, secondDraft); err != nil {
			t.Fatalf("save revision 1: %v", err)
		}
		if _, err := database.CorrectRevision(ctx, correctionInputFor(first, user)); !errors.Is(err, ErrQuotationRevisionNotLatest) {
			t.Fatalf("older revision error = %v; want ErrQuotationRevisionNotLatest", err)
		}
	})
	t.Run("policy guards", func(t *testing.T) {
		database := openTestSchema(t, "vera_qc_guard_policy")
		ctx := poContext(t, database)
		user := poTestUser(t, database)
		old := correctionSeedQuotation(t, database, "Policy", "old-signature")
		customerInput := correctionInputFor(old, user)
		customerInput.Draft.CustomerCode = 3
		if _, err := database.CorrectRevision(ctx, customerInput); !errors.Is(err, ErrQuotationCorrectionCustomerLocked) {
			t.Fatalf("customer guard error = %v; want ErrQuotationCorrectionCustomerLocked", err)
		}
		currencyInput := correctionInputFor(old, user)
		currencyInput.Draft.Currency = "EUR"
		if _, err := database.CorrectRevision(ctx, currencyInput); !errors.Is(err, ErrQuotationCorrectionCurrencyLocked) {
			t.Fatalf("currency guard error = %v; want ErrQuotationCorrectionCurrencyLocked", err)
		}
		reasonInput := correctionInputFor(old, user)
		reasonInput.Reason = strings.Repeat("界", 501)
		if _, err := database.CorrectRevision(ctx, reasonInput); !errors.Is(err, ErrQuotationCorrectionReasonTooLong) {
			t.Fatalf("reason guard error = %v; want ErrQuotationCorrectionReasonTooLong", err)
		}
		unsignedInput := correctionInputFor(old, user)
		unsignedInput.Draft.Signature = ""
		if _, err := database.CorrectRevision(ctx, unsignedInput); !errors.Is(err, ErrQuotationCorrectionSigningUnavailable) {
			t.Fatalf("unsigned draft error = %v; want ErrQuotationCorrectionSigningUnavailable", err)
		}
	})
	t.Run("purchase order and reconciliation references", func(t *testing.T) {
		cases := []struct {
			name  string
			setup func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord)
		}{
			{
				name: "draft purchase order",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
						QuotationID: target.ID, RevisionNumber: target.RevisionNumber, CreatedBy: user.ID,
					}); err != nil {
						t.Fatalf("create draft po: %v", err)
					}
				},
			},
			{
				name: "saved purchase order",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					savedPurchaseOrder(t, database, ctx, user, target, "PO-QC-SAVED-"+fmt.Sprint(time.Now().UnixNano()))
				},
			},
			{
				name: "former purchase order",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					saved := savedPurchaseOrder(t, database, ctx, user, target, "PO-QC-FORMER-"+fmt.Sprint(time.Now().UnixNano()))
					pool, err := database.poolOrError()
					if err != nil {
						t.Fatalf("pool: %v", err)
					}
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						UPDATE %s.purchase_orders
						SET quotation_id = NULL,
						    former_quotation_id = $2,
						    former_quotation_uuid = $3::uuid,
						    former_quote_number = $4,
						    former_source_revision = $5
						WHERE id = $1`, database.configSchema()),
						saved.ID, target.ID, target.UUID, target.QuoteNumber, target.RevisionNumber); err != nil {
						t.Fatalf("convert po to former: %v", err)
					}
				},
			},
			{
				name: "allocation",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					other := seedFinalizeQuotation(t, database, 3, "PT. Other", "Other allocation")
					saved := savedPurchaseOrder(t, database, ctx, user, other, "PO-QC-ALLOC-"+fmt.Sprint(time.Now().UnixNano()))
					pool, err := database.poolOrError()
					if err != nil {
						t.Fatalf("pool: %v", err)
					}
					schema := database.configSchema()
					orgID := correctionOrgID(t, database, saved.ID)
					revisionID := correctionRevisionID(t, database, target.ID, target.RevisionNumber)
					var itemID int64
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_items (
							org_id, purchase_order_id, line_number, description, quotation_item_no,
							quantity_scaled, uom, unit_price_minor
						) VALUES ($1, $2, 99, 'allocation line', 1, 1000, 'Pc', 1000)
						RETURNING id`, schema), orgID, saved.ID).Scan(&itemID); err != nil {
						t.Fatalf("insert po item for allocation: %v", err)
					}
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						DELETE FROM %s.purchase_order_allocations WHERE purchase_order_id = $1`,
						schema), saved.ID); err != nil {
						t.Fatalf("clear other po allocations: %v", err)
					}
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_allocations (
							org_id, purchase_order_id, purchase_order_item_id,
							quotation_id, source_revision, source_revision_id,
							quotation_item_no, quantity_scaled, source_uom, ordered_uom,
							quoted_unit_price_minor, revenue_minor
						) VALUES ($1,$2,$3,$4,$5,$6,1,1000,'Pc','Pc',1000,1000)`, schema),
						orgID, saved.ID, itemID, target.ID, target.RevisionNumber, revisionID); err != nil {
						t.Fatalf("insert allocation referencing target: %v", err)
					}
				},
			},
			{
				name: "correction allocation",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					other := seedFinalizeQuotation(t, database, 3, "PT. Other", "Other correction allocation")
					saved := savedPurchaseOrder(t, database, ctx, user, other, "PO-QC-CORRALLOC-"+fmt.Sprint(time.Now().UnixNano()))
					if _, err := database.CorrectPurchaseOrder(ctx, correctionInput(saved, user, "snapshot reason", saved.Version)); err != nil {
						t.Fatalf("correct other po: %v", err)
					}
					pool, err := database.poolOrError()
					if err != nil {
						t.Fatalf("pool: %v", err)
					}
					schema := database.configSchema()
					var correctionID int64
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						SELECT id FROM %s.purchase_order_corrections
						WHERE purchase_order_id = $1 ORDER BY id DESC LIMIT 1`, schema),
						saved.ID).Scan(&correctionID); err != nil {
						t.Fatalf("read other po correction: %v", err)
					}
					revisionID := correctionRevisionID(t, database, target.ID, target.RevisionNumber)
					orgID := correctionOrgID(t, database, saved.ID)
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_correction_allocations (
							org_id, correction_id, line_number, quotation_id, source_revision,
							source_revision_id, quotation_item_no, quantity_scaled,
							source_uom, ordered_uom, quoted_unit_price_minor, revenue_minor
						) VALUES ($1, $2, 1, $3, $4, $5, 1, 1000, 'Pc', 'Pc', 1000, 1000)`, schema),
						orgID, correctionID, target.ID, target.RevisionNumber, revisionID); err != nil {
						t.Fatalf("insert correction allocation referencing target: %v", err)
					}
				},
			},
			{
				name: "correction snapshot",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					other := seedFinalizeQuotation(t, database, 3, "PT. Other", "Other correction snapshot")
					saved := savedPurchaseOrder(t, database, ctx, user, other, "PO-QC-CORRSNAP-"+fmt.Sprint(time.Now().UnixNano()))
					if _, err := database.CorrectPurchaseOrder(ctx, correctionInput(saved, user, "snapshot reason", saved.Version)); err != nil {
						t.Fatalf("correct other po: %v", err)
					}
					pool, err := database.poolOrError()
					if err != nil {
						t.Fatalf("pool: %v", err)
					}
					schema := database.configSchema()
					var correctionID int64
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						SELECT id FROM %s.purchase_order_corrections
						WHERE purchase_order_id = $1 ORDER BY id DESC LIMIT 1`, schema),
						saved.ID).Scan(&correctionID); err != nil {
						t.Fatalf("read other po correction: %v", err)
					}
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_corrections (
							uuid, org_id, purchase_order_id, previous_version, resulting_version,
							kind, state, reason, actor, quotation_id, source_revision,
							quote_number, customer_id, currency, received_date
						)
						SELECT gen_random_uuid(), org_id, purchase_order_id,
						       previous_version + 100, resulting_version + 100,
						       kind, state, reason, actor, $2, $3,
						       $4, customer_id, currency, received_date
						FROM %s.purchase_order_corrections WHERE id = $1`, schema, schema),
						correctionID, target.ID, target.RevisionNumber, target.QuoteNumber); err != nil {
						t.Fatalf("clone correction snapshot referencing target: %v", err)
					}
				},
			},
			{
				name: "source repair snapshot",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					other := seedFinalizeQuotation(t, database, 3, "PT. Other", "Other source repair")
					saved := savedPurchaseOrder(t, database, ctx, user, other, "PO-QC-REPAIR-"+fmt.Sprint(time.Now().UnixNano()))
					if _, err := database.CorrectPurchaseOrder(ctx, correctionInput(saved, user, "repair reason", saved.Version)); err != nil {
						t.Fatalf("correct other po: %v", err)
					}
					pool, err := database.poolOrError()
					if err != nil {
						t.Fatalf("pool: %v", err)
					}
					schema := database.configSchema()
					var correctionID int64
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						SELECT id FROM %s.purchase_order_corrections
						WHERE purchase_order_id = $1 ORDER BY id DESC LIMIT 1`, schema),
						saved.ID).Scan(&correctionID); err != nil {
						t.Fatalf("read other po correction: %v", err)
					}
					orgID := correctionOrgID(t, database, saved.ID)
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_source_repairs (
							org_id, correction_id, previous_quotation_id, previous_source_revision,
							previous_customer_id, new_quotation_id, new_source_revision,
							new_customer_id
						) VALUES ($1,$2,$3,$4,2,$5,$6,3)`, schema),
						orgID, correctionID, target.ID, target.RevisionNumber, other.ID, other.RevisionNumber); err != nil {
						t.Fatalf("insert source repair referencing target: %v", err)
					}
				},
			},
			{
				name: "reconciliation session",
				setup: func(t *testing.T, database *Store, ctx context.Context, user AuthUser, target QuotationRecord) {
					other := seedFinalizeQuotation(t, database, 3, "PT. Other", "Other reconciliation")
					draft := createFinalizeDraft(t, database, ctx, user, other)
					pool, err := database.poolOrError()
					if err != nil {
						t.Fatalf("pool: %v", err)
					}
					schema := database.configSchema()
					orgID := correctionOrgID(t, database, draft.ID)
					revisionID := correctionRevisionID(t, database, target.ID, target.RevisionNumber)
					if _, err := pool.Exec(ctx, fmt.Sprintf(`
						DELETE FROM %s.purchase_order_reconciliation_sessions
						WHERE purchase_order_id = $1 AND active`, schema), draft.ID); err != nil {
						t.Fatalf("clear other po reconciliation sessions: %v", err)
					}
					var sessionID int64
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_reconciliation_sessions (
							org_id, purchase_order_id, source_quotation_id, source_revision,
							source_revision_id, generation, active, readonly, po_version,
							line_identities, created_by
						) VALUES ($1,$2,$3,$4,$5,1,TRUE,FALSE,$6,'[]'::jsonb,$7)
						RETURNING id`, schema),
						orgID, draft.ID, target.ID, target.RevisionNumber, revisionID,
						draft.Version, user.ID).Scan(&sessionID); err != nil {
						t.Fatalf("insert reconciliation session: %v", err)
					}
					var itemID int64
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						INSERT INTO %s.purchase_order_reconciliation_items (
							org_id, session_id, purchase_order_id, key, field, kind,
							label, status, actor_id, history
						) VALUES ($1,$2,$3,'ql:1:item','line:description','difference',
							'Reconciliation line','unresolved',$4,'[]'::jsonb)
						RETURNING id`, schema),
						orgID, sessionID, draft.ID, user.ID).Scan(&itemID); err != nil {
						t.Fatalf("insert reconciliation item: %v", err)
					}
					var storedItemCount int
					if err := pool.QueryRow(ctx, fmt.Sprintf(`
						SELECT COUNT(*) FROM %s.purchase_order_reconciliation_items
						WHERE id = $1 AND session_id = $2`, schema), itemID, sessionID).Scan(&storedItemCount); err != nil {
						t.Fatalf("read reconciliation item guard row: %v", err)
					}
					if storedItemCount != 1 {
						t.Fatalf("reconciliation item guard rows = %d; want 1", storedItemCount)
					}
				},
			},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				database := openTestSchema(t, "vera_qc_po_"+strings.ReplaceAll(tc.name, " ", "_"))
				ctx := poContext(t, database)
				user := poTestUser(t, database)
				target := correctionSeedQuotation(t, database, "Guard "+tc.name, "old-signature")
				tc.setup(t, database, ctx, user, target)
				_, err := database.CorrectRevision(ctx, correctionInputFor(target, user))
				if !errors.Is(err, ErrQuotationRevisionHasPurchaseOrders) {
					t.Fatalf("correction error = %v; want ErrQuotationRevisionHasPurchaseOrders", err)
				}
			})
		}
	})
	t.Run("other revision purchase order does not block latest", func(t *testing.T) {
		database := openTestSchema(t, "vera_qc_other_rev_po")
		ctx := poContext(t, database)
		user := poTestUser(t, database)
		first := correctionSeedQuotation(t, database, "First rev", "old-signature")
		secondDraft := correctionNewDraft(first)
		secondDraft.QuoteNumber = first.QuoteNumber
		secondDraft.RevisionNumber = 1
		second, err := database.SaveRevision(ctx, secondDraft)
		if err != nil {
			t.Fatalf("save revision 1: %v", err)
		}
		if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
			QuotationID: first.ID, RevisionNumber: 0, CreatedBy: user.ID,
		}); err != nil {
			t.Fatalf("create po on revision 0: %v", err)
		}
		result, err := database.CorrectRevision(ctx, correctionInputFor(second, user))
		if err != nil {
			t.Fatalf("correct latest revision with po on older revision: %v", err)
		}
		if result.RevisionNumber != 1 {
			t.Errorf("corrected revision = %d; want 1", result.RevisionNumber)
		}
	})
}

func TestQuotationCorrectionDetailFlags(t *testing.T) {
	database := openTestSchema(t, "vera_qc_detail_flags")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	admin := poRepairAdmin(t, database)
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	schema := database.configSchema()
	old := correctionSeedQuotation(t, database, "Flags base", "old-signature")
	issued := time.Date(2026, 1, 15, 17, 30, 0, 0, time.UTC)
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions SET created_at = $2
		WHERE quotation_id = $1 AND revision_number = 0`, schema), old.ID, issued); err != nil {
		t.Fatalf("set issue time: %v", err)
	}
	zero := int16(0)
	record, err := database.GetQuotation(ctx, old.ID, &zero)
	if err != nil {
		t.Fatalf("get latest detail: %v", err)
	}
	if record.IssuedAt != "2026-01-16" {
		t.Errorf("IssuedAt = %q; want WIB date 2026-01-16", record.IssuedAt)
	}
	if !record.CanCorrectSameRevision || record.SameRevisionCorrectionBlockedReason != "" {
		t.Errorf("latest open no PO flags = %v/%q",
			record.CanCorrectSameRevision, record.SameRevisionCorrectionBlockedReason)
	}
	secondDraft := correctionNewDraft(old)
	secondDraft.QuoteNumber = old.QuoteNumber
	secondDraft.RevisionNumber = 1
	if _, err := database.SaveRevision(ctx, secondDraft); err != nil {
		t.Fatalf("save revision 1: %v", err)
	}
	older, err := database.GetQuotation(ctx, old.ID, &zero)
	if err != nil {
		t.Fatalf("get older detail: %v", err)
	}
	if older.CanCorrectSameRevision || older.SameRevisionCorrectionBlockedReason != "revision_not_latest" {
		t.Errorf("older revision flags = %v/%q; want false/revision_not_latest",
			older.CanCorrectSameRevision, older.SameRevisionCorrectionBlockedReason)
	}
	one := int16(1)
	latest, err := database.GetQuotation(ctx, old.ID, &one)
	if err != nil {
		t.Fatalf("get latest detail: %v", err)
	}
	if !latest.CanCorrectSameRevision || latest.SameRevisionCorrectionBlockedReason != "" {
		t.Errorf("latest revision flags = %v/%q; want true/empty",
			latest.CanCorrectSameRevision, latest.SameRevisionCorrectionBlockedReason)
	}
	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID: old.ID, RevisionNumber: 1, CreatedBy: user.ID,
	}); err != nil {
		t.Fatalf("create po on latest: %v", err)
	}
	withPO, err := database.GetQuotation(ctx, old.ID, &one)
	if err != nil {
		t.Fatalf("get detail with po: %v", err)
	}
	if withPO.CanCorrectSameRevision || withPO.SameRevisionCorrectionBlockedReason != "revision_has_purchase_orders" {
		t.Errorf("with PO flags = %v/%q; want false/revision_has_purchase_orders",
			withPO.CanCorrectSameRevision, withPO.SameRevisionCorrectionBlockedReason)
	}
	closedQuotation := correctionSeedQuotation(t, database, "Closed flags", "old-signature")
	if _, err := database.CloseQuotation(ctx, closedQuotation.ID, "customer cancelled", admin.ID); err != nil {
		t.Fatalf("close second quotation: %v", err)
	}
	closedRecord, err := database.GetQuotation(ctx, closedQuotation.ID, nil)
	if err != nil {
		t.Fatalf("get closed detail: %v", err)
	}
	if closedRecord.CanCorrectSameRevision || closedRecord.SameRevisionCorrectionBlockedReason != "quotation_closed" {
		t.Errorf("closed flags = %v/%q; want false/quotation_closed",
			closedRecord.CanCorrectSameRevision, closedRecord.SameRevisionCorrectionBlockedReason)
	}
	if closedRecord.IssuedAt == "" {
		t.Error("closed detail IssuedAt is empty")
	}
}

func TestCorrectedShortIDGenerationAndCollisions(t *testing.T) {
	database := openTestSchema(t, "vera_qc_shortid")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	old := correctionSeedQuotation(t, database, "Short id base", "old-signature")
	compact := strings.ReplaceAll(old.UUID, "-", "")
	prefix := strings.ToLower(compact[:14])
	seen := map[string]bool{}
	for i := 0; i < 8; i++ {
		candidate, err := database.GenerateCorrectedShortID(ctx, old.UUID, 2)
		if err != nil {
			t.Fatalf("generate short id %d: %v", i, err)
		}
		if len(candidate) != 16 || !validCorrectedShortID(candidate) {
			t.Fatalf("candidate %q is not 16 lowercase hex", candidate)
		}
		if !strings.HasSuffix(candidate, "02") {
			t.Errorf("candidate %q does not carry revision suffix 02", candidate)
		}
		if candidate[:14] == prefix {
			t.Errorf("candidate %q reused the quotation UUID prefix", candidate)
		}
		if candidate == ShortIDForRevision(old.UUID, 2) {
			t.Errorf("candidate %q equals the deterministic short id", candidate)
		}
		if seen[candidate] {
			t.Errorf("candidate %q repeated", candidate)
		}
		seen[candidate] = true
	}
	other := correctionSeedQuotation(t, database, "Short id collision source", "old-signature")
	available, err := database.NewCorrectedShortIDAvailable(ctx, other.ShortID)
	if err != nil {
		t.Fatalf("check existing short id availability: %v", err)
	}
	if available {
		t.Error("existing short id reported available")
	}
	fresh := strings.Repeat("1", 14) + "02"
	if fresh == strings.ToLower(strings.ReplaceAll(other.UUID, "-", ""))[:14]+"02" {
		fresh = strings.Repeat("2", 14) + "02"
	}
	available, err = database.NewCorrectedShortIDAvailable(ctx, fresh)
	if err != nil {
		t.Fatalf("check fresh short id availability: %v", err)
	}
	if !available {
		t.Error("fresh short id reported unavailable")
	}
	collisionInput := correctionInputFor(old, user)
	collisionInput.NewShortID = other.ShortID
	if _, err := database.CorrectRevision(ctx, collisionInput); !errors.Is(err, ErrQuotationCorrectionShortIDCollision) {
		t.Fatalf("collision with current short id error = %v; want ErrQuotationCorrectionShortIDCollision", err)
	}
	oldShortInput := correctionInputFor(old, user)
	oldShortInput.NewShortID = old.ShortID
	if _, err := database.CorrectRevision(ctx, oldShortInput); !errors.Is(err, ErrQuotationCorrectionShortIDCollision) {
		t.Fatalf("collision with old short id error = %v; want ErrQuotationCorrectionShortIDCollision", err)
	}
	invalidInput := correctionInputFor(old, user)
	invalidInput.NewShortID = "ZZZZZZZZZZZZZZZZ"
	if _, err := database.CorrectRevision(ctx, invalidInput); !errors.Is(err, ErrQuotationCorrectionShortIDCollision) {
		t.Fatalf("invalid short id error = %v; want ErrQuotationCorrectionShortIDCollision", err)
	}
	okInput := correctionInputFor(old, user)
	okInput.NewShortID = fresh
	result, err := database.CorrectRevision(ctx, okInput)
	if err != nil {
		t.Fatalf("correction with explicit short id: %v", err)
	}
	if result.ShortID != fresh {
		t.Errorf("explicit short id result = %q; want %q", result.ShortID, fresh)
	}
	archived, err := database.GetSupersededRevisionEvidenceByShortID(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("read archived row: %v", err)
	}
	if archived.ReplacedByShortID != fresh {
		t.Errorf("archived replaced_by = %q; want %q", archived.ReplacedByShortID, fresh)
	}
	available, err = database.NewCorrectedShortIDAvailable(ctx, fresh)
	if err != nil {
		t.Fatalf("check replaced short id availability: %v", err)
	}
	if available {
		t.Error("short id that is now current reported available")
	}
	available, err = database.NewCorrectedShortIDAvailable(ctx, old.ShortID)
	if err != nil {
		t.Fatalf("check superseded-only short id availability: %v", err)
	}
	if available {
		t.Error("short id held only in superseded verifications reported available")
	}
	supersededInput := correctionInputFor(old, user)
	supersededInput.NewShortID = old.ShortID
	if _, err := database.CorrectRevision(ctx, supersededInput); !errors.Is(err, ErrQuotationCorrectionShortIDCollision) {
		t.Fatalf("collision with superseded-only short id error = %v; want ErrQuotationCorrectionShortIDCollision", err)
	}
	firstRaw, err := hex.DecodeString(old.ShortID[:14])
	if err != nil {
		t.Fatalf("decode superseded short id prefix: %v", err)
	}
	secondCandidate := strings.Repeat("b", 14) + "00"
	secondRaw, err := hex.DecodeString(secondCandidate[:14])
	if err != nil {
		t.Fatalf("decode fresh short id prefix: %v", err)
	}
	originalReader := rand.Reader
	t.Cleanup(func() { rand.Reader = originalReader })
	rand.Reader = bytes.NewReader(append(firstRaw, secondRaw...))
	avoided, err := database.GenerateCorrectedShortID(ctx, other.UUID, 0)
	if err != nil {
		t.Fatalf("generate short id avoiding superseded collision: %v", err)
	}
	if avoided == old.ShortID {
		t.Fatalf("generated short id reused superseded-only candidate %q", avoided)
	}
	if avoided != secondCandidate {
		t.Errorf("generated short id = %q; want %q after skipping archived candidate", avoided, secondCandidate)
	}
}
