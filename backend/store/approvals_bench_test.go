package store

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

func BenchmarkHashCanonicalJSON(b *testing.B) {
	for _, lines := range []int{10, 40} {
		payload := benchDraftPayload(lines)
		b.Run(fmt.Sprintf("%d_lines", lines), func(b *testing.B) {
			b.ReportAllocs()
			b.SetBytes(int64(len(payload)))
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				hash, err := HashCanonicalJSON(payload)
				if err != nil {
					b.Fatal(err)
				}
				if len(hash) != 64 {
					b.Fatalf("hash length = %d", len(hash))
				}
			}
		})
	}
}

func BenchmarkHashPurchaseOrder(b *testing.B) {
	for _, lines := range []int{20, 60} {
		order := benchPurchaseOrder(lines)
		b.Run(fmt.Sprintf("%d_lines", lines), func(b *testing.B) {
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if hash := HashPurchaseOrder(order); len(hash) != 64 {
					b.Fatalf("hash length = %d", len(hash))
				}
			}
		})
	}
}

type approvalBenchFixture struct {
	reviewerID int64
	staffID    int64
	draftID    int64
	poID       int64
	teamIDs    []int64
}

func BenchmarkApprovalStoreQueries(b *testing.B) {
	database := openTestDatabase(b, "vera_approval_bench").Store
	ctx := testOrgCtx(b, database)
	org, err := database.RequireOrg(ctx)
	if err != nil {
		b.Fatalf("default organization: %v", err)
	}
	fixture := seedApprovalBenchmark(b, database, org.ID)
	logApprovalBenchPlans(b, database, org.ID, fixture)

	b.Run("ListTeams", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			teams, err := database.ListTeams(ctx)
			if err != nil {
				b.Fatal(err)
			}
			if len(teams) == 0 {
				b.Fatal("no teams returned")
			}
		}
	})

	for _, includeDecided := range []bool{false, true} {
		name := "ListApprovalQueuePending"
		if includeDecided {
			name = "ListApprovalQueueAll"
		}
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				requests, err := database.ListApprovalQueue(ctx, fixture.reviewerID, includeDecided)
				if err != nil {
					b.Fatal(err)
				}
				if len(requests) == 0 {
					b.Fatal("no approval requests returned")
				}
			}
		})
	}

	b.Run("GetDocumentApprovalStatusDraft", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			status, err := database.GetDocumentApprovalStatus(
				ctx, fixture.staffID, ApprovalDocQuotationDraft, fixture.draftID)
			if err != nil {
				b.Fatal(err)
			}
			if status.Latest == nil {
				b.Fatal("missing latest approval for draft")
			}
		}
	})

	b.Run("GetDocumentApprovalStatusPO", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			status, err := database.GetDocumentApprovalStatus(
				ctx, fixture.staffID, ApprovalDocPurchaseOrder, fixture.poID)
			if err != nil {
				b.Fatal(err)
			}
			if status.Latest == nil {
				b.Fatal("missing latest approval for purchase order")
			}
		}
	})
}

func benchDraftPayload(lineCount int) json.RawMessage {
	lines := make([]map[string]any, 0, lineCount)
	for i := 0; i < lineCount; i++ {
		lines = append(lines, map[string]any{
			"id":            i + 1,
			"no":            i + 1,
			"description":   fmt.Sprintf("CNC machined aluminium housing %02d - anodized finish", i+1),
			"qty":           fmt.Sprintf("%d", (i%9)+1),
			"uom":           "Pc",
			"unitCost":      fmt.Sprintf("%d.25", 1200+i*37),
			"marginEnabled": i%3 != 0,
			"marginPercent": fmt.Sprintf("%d", 12+(i%5)),
			"discount":      fmt.Sprintf("%d", i%4),
			"subItems": []map[string]any{
				{
					"subNo":       1,
					"description": fmt.Sprintf("Inspection certificate for line %02d", i+1),
					"qty":         "1",
					"uom":         "Lot",
					"unitCost":    "75.50",
				},
			},
		})
	}
	payload := map[string]any{
		"version":      3,
		"currency":     "USD",
		"label":        "Benchmark Quotation Draft",
		"subject":      "Supply of precision machined components",
		"customerName": "PT. Infineon Technologies Batam",
		"customerId":   2,
		"itemCount":    lineCount,
		"notes":        []string{"CIF Batam", "Lead time 14 days", "Payment 30 days"},
		"lines":        lines,
		"totals": map[string]any{
			"subtotal":     1250000,
			"discount":     12500,
			"ppn":          137775,
			"grandTotal":   1370275,
			"marginAmount": 232500,
		},
		"meta": map[string]any{
			"createdBy": "bench-user",
			"taxZone":   "FTZ",
			"taxType":   "Goods",
			"revision":  1,
		},
	}
	data, err := json.Marshal(payload)
	if err != nil {
		panic(err)
	}
	return data
}

func benchPurchaseOrder(lineCount int) PurchaseOrder {
	poDate := time.Date(2026, 1, 8, 0, 0, 0, 0, time.UTC)
	requested := time.Date(2026, 2, 10, 0, 0, 0, 0, time.UTC)
	received := time.Date(2026, 1, 9, 0, 0, 0, 0, time.UTC)
	lateDays := 3
	lateReceived := time.Date(2026, 1, 8, 0, 0, 0, 0, time.UTC)
	lateValid := time.Date(2026, 2, 7, 0, 0, 0, 0, time.UTC)
	order := PurchaseOrder{
		QuoteNumber:              "Q-2026-000123",
		QuotationID:              123,
		SourceRevision:           2,
		CustomerID:               2,
		CustomerName:             "PT. Infineon Technologies Batam",
		BillingAddress:           "Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam",
		DeliveryAddress:          "Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam",
		ShipToCode:               "BATAM-317",
		ContactEmail:             "purchasing@infineon-batam.example",
		ContactPhone:             "+62-778-000-1234",
		PONumber:                 "PO-2026-000456",
		Incoterms:                "CIF",
		PaymentTerms:             "30 days net",
		Currency:                 "USD",
		TaxZone:                  "FTZ",
		TaxType:                  "Goods",
		ServiceCategory:          "Manufacturing",
		TaxCategory:              "Standard",
		BusinessCategory:         "FM",
		PODate:                   &poDate,
		ReceivedDate:             received,
		RequestedDeliveryDate:    &requested,
		DiscountPercent:          2,
		PpnBps:                   1100,
		SubtotalMinor:            125000000,
		DiscountMinor:            2500000,
		PpnMinor:                 13475000,
		AdjustmentMinor:          5000,
		AdjustmentReason:         "Rounding adjustment",
		GrandTotalMinor:          135955000,
		PrintedSubtotalMinor:     125000000,
		PrintedDiscountMinor:     2500000,
		PrintedPpnMinor:          13475000,
		PrintedGrandTotalMinor:   135955000,
		LateValidityAcceptedAt:   &poDate,
		LateValidityDaysPast:     &lateDays,
		LateValidityNote:         "Customer accepted revised delivery window",
		LateValidityReceivedDate: &lateReceived,
		LateValidityValidUntil:   &lateValid,
		State:                    PurchaseOrderStateDraft,
	}
	groupCount := 3
	if lineCount < groupCount {
		groupCount = lineCount
	}
	order.AggregateGroups = make([]PurchaseOrderAggregateGroup, groupCount)
	for i := 0; i < groupCount; i++ {
		order.AggregateGroups[i] = PurchaseOrderAggregateGroup{
			ID:                     int64(i + 1),
			DisplayOrder:           i + 1,
			Title:                  fmt.Sprintf("Assembly package %d", i+1),
			OrderedQuantityScaled:  50000,
			OrderedUoM:             "Lot",
			ShowChildrenToCustomer: i%2 == 0,
		}
	}
	order.Items = make([]PurchaseOrderItem, lineCount)
	for i := 0; i < lineCount; i++ {
		itemNo := i + 1
		subNo := (i % 3) + 1
		order.Items[i] = PurchaseOrderItem{
			LineNumber:          i + 1,
			QuotationItemNo:     &itemNo,
			QuotationSubNo:      &subNo,
			LineKind:            PurchaseOrderLineKindQuotation,
			Description:         fmt.Sprintf("CNC machined aluminium housing %02d - anodized finish", i+1),
			QuantityScaled:      int64((i%9)+1) * 1000,
			UoM:                 "Pc",
			UnitPriceMinor:      int64(120000 + i*3700),
			DiscountEnabled:     i%3 == 0,
			DiscountPercent:     int16(i % 4),
			GrossMinor:          int64(120000+i*3700) * int64((i%9)+1),
			DiscountMinor:       int64(1200 + i*10),
			NetMinor:            int64(118800+i*3700) * int64((i%9)+1),
			GroupKey:            fmt.Sprintf("g:%d", (i%groupCount)+1),
			ParentDescription:   fmt.Sprintf("Assembly package %d", (i%groupCount)+1),
			DescriptionLines:    []string{"Inspection certificate required", fmt.Sprintf("Batch %d", i+1)},
			AggregateGroupID:    int64((i % groupCount) + 1),
			AggregateGroupIndex: (i % groupCount) + 1,
		}
	}
	return order
}

func seedApprovalBenchmark(b testing.TB, database *Store, orgID string) approvalBenchFixture {
	b.Helper()
	schema := database.configSchema()
	owner := ownerPool(b, database)
	ctx := context.Background()

	payload := benchDraftPayload(24)

	var reviewerID int64
	if err := owner.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.users (org_id, email, display_name, password_hash, role)
		VALUES ($1, 'bench-reviewer@example.com', 'Bench Reviewer', 'hash', 'supervisor')
		RETURNING id`, schema), orgID).Scan(&reviewerID); err != nil {
		b.Fatalf("seed benchmark reviewer: %v", err)
	}
	if _, err := owner.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.users (org_id, email, display_name, password_hash, role)
		SELECT $1, 'bench-staff-' || lpad(i::text, 3, '0') || '@example.com',
		       'Bench Staff ' || lpad(i::text, 3, '0'), 'hash', 'staff'
		FROM generate_series(1, 80) AS i`, schema), orgID); err != nil {
		b.Fatalf("seed benchmark staff: %v", err)
	}
	staffRows, err := owner.Query(ctx, fmt.Sprintf(`
		SELECT id FROM %s.users
		WHERE org_id = $1 AND email LIKE 'bench-staff-%%'
		ORDER BY email`, schema), orgID)
	if err != nil {
		b.Fatalf("load benchmark staff ids: %v", err)
	}
	staffIDs := make([]int64, 0, 80)
	for staffRows.Next() {
		var id int64
		if err := staffRows.Scan(&id); err != nil {
			staffRows.Close()
			b.Fatalf("scan benchmark staff id: %v", err)
		}
		staffIDs = append(staffIDs, id)
	}
	if err := staffRows.Err(); err != nil {
		staffRows.Close()
		b.Fatalf("iterate benchmark staff ids: %v", err)
	}
	staffRows.Close()

	if _, err := owner.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.teams (org_id, name)
		SELECT $1, 'Bench Team ' || lpad(i::text, 2, '0')
		FROM generate_series(1, 15) AS i`, schema), orgID); err != nil {
		b.Fatalf("seed benchmark teams: %v", err)
	}
	teamRows, err := owner.Query(ctx, fmt.Sprintf(`
		SELECT id FROM %s.teams WHERE org_id = $1 ORDER BY id`, schema), orgID)
	if err != nil {
		b.Fatalf("load benchmark team ids: %v", err)
	}
	teamIDs := make([]int64, 0, 15)
	for teamRows.Next() {
		var id int64
		if err := teamRows.Scan(&id); err != nil {
			teamRows.Close()
			b.Fatalf("scan benchmark team id: %v", err)
		}
		teamIDs = append(teamIDs, id)
	}
	if err := teamRows.Err(); err != nil {
		teamRows.Close()
		b.Fatalf("iterate benchmark team ids: %v", err)
	}
	teamRows.Close()

	tx, err := owner.Begin(ctx)
	if err != nil {
		b.Fatalf("begin benchmark seed: %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	for index, teamID := range teamIDs {
		role := "member"
		memberID := staffIDs[index%len(staffIDs)]
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
			VALUES ($1, $2, $3, $4)`, schema), orgID, teamID, memberID, role); err != nil {
			b.Fatalf("seed team member: %v", err)
		}
		if index < 8 {
			if _, err := tx.Exec(ctx, fmt.Sprintf(`
				INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
				VALUES ($1, $2, $3, 'supervisor')`, schema), orgID, teamID, reviewerID); err != nil {
				b.Fatalf("seed team supervisor: %v", err)
			}
		}
		for offset := 1; offset <= 4; offset++ {
			memberID := staffIDs[(index*4+offset)%len(staffIDs)]
			if _, err := tx.Exec(ctx, fmt.Sprintf(`
				INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
				VALUES ($1, $2, $3, 'member')
				ON CONFLICT (team_id, user_id) DO NOTHING`, schema), orgID, teamID, memberID); err != nil {
				b.Fatalf("seed team member: %v", err)
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		b.Fatalf("commit benchmark team members: %v", err)
	}

	if _, err := owner.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile SET approval_required = TRUE WHERE org_id = $1`, schema), orgID); err != nil {
		b.Fatalf("enable benchmark approval requirement: %v", err)
	}

	if _, err := owner.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_drafts (
			org_id, user_id, label, subject, customer_name, item_count, currency, payload
		)
		SELECT $1, $2, 'Bench Draft ' || lpad(i::text, 3, '0'),
		       'Benchmark subject', 'PT. Infineon Technologies Batam', 24, 'USD', $3::jsonb
		FROM generate_series(1, 120) AS i`, schema), orgID, staffIDs[0], string(payload)); err != nil {
		b.Fatalf("seed benchmark drafts: %v", err)
	}
	var draftID int64
	if err := owner.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.quotation_drafts WHERE org_id = $1 ORDER BY id DESC LIMIT 1`, schema), orgID).
		Scan(&draftID); err != nil {
		b.Fatalf("load benchmark draft id: %v", err)
	}

	ctxOrg := ContextWithOrg(ctx, orgID)
	staffUser := AuthUser{ID: staffIDs[0], OrgID: orgID, Email: "bench-staff-001@example.com", DisplayName: "Bench Staff 001", Role: "staff"}
	items := make([]RevisionItem, 24)
	for i := range items {
		items[i] = RevisionItem{
			ItemNo:                i + 1,
			Description:           fmt.Sprintf("CNC machined aluminium housing %02d - anodized finish", i+1),
			Qty:                   int64((i % 9) + 1),
			UoM:                   "Pc",
			UnitPrice:             int64(120000 + i*3700),
			MarginPercent:         12,
			MarginAmount:          14000,
			OriginalTotal:         int64(120000 + i*3700),
			MarginalizedUnitPrice: int64(134000 + i*3700),
			MarginalizedTotal:     int64(134000 + i*3700),
			ListUnitPrice:         int64(120000 + i*3700),
		}
	}
	quotation, err := database.SaveRevision(ctxOrg, RevisionDraft{
		CustomerCode:     2,
		CustomerName:     "PT. Infineon Technologies Batam",
		CustomerAddress:  "Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam",
		Subject:          "Benchmark purchase order approval",
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  30,
		LeadTimeDays:     14,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		HTMLSnapshot:     "<html>bench</html>",
		Items:            items,
		Totals: RevisionTotals{
			OriginalSubtotal:          125000000,
			OriginalGrand:             125000000,
			MarginalizedSubtotal:      125000000,
			MarginalizedGrand:         125000000,
			TaxAmount:                 13750000,
			MarginalizedGrandAfterTax: 138750000,
			CustomerGrandTotal:        138750000,
		},
	})
	if err != nil {
		b.Fatalf("seed benchmark quotation: %v", err)
	}
	draftPO, err := database.CreatePurchaseOrderDraft(ctxOrg, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      staffUser.ID,
	})
	if err != nil {
		b.Fatalf("seed benchmark PO draft: %v", err)
	}

	if _, err := owner.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.approval_requests (
			org_id, team_id, document_type, document_id, document_label,
			content_hash, submitted_by, submitted_at, status,
			decided_at, decided_by, decision_feedback
		)
		SELECT $1,
		       ($2::bigint[])[1 + (i %% array_length($2::bigint[], 1))],
		       CASE WHEN i %% 2 = 0 THEN 'quotation_draft' ELSE 'purchase_order' END,
		       CASE WHEN i %% 2 = 0 THEN $4::bigint ELSE $5::bigint END,
		       'Bench document ' || i,
		       repeat('a', 64),
		       ($3::bigint[])[1 + (i %% array_length($3::bigint[], 1))],
		       NOW() - ((400 - i) || ' minutes')::interval,
		       CASE WHEN i %% 5 = 0 THEN 'approved' WHEN i %% 7 = 0 THEN 'rejected' WHEN i %% 11 = 0 THEN 'stale' ELSE 'pending' END,
		       CASE WHEN i %% 5 = 0 OR i %% 7 = 0 THEN NOW() ELSE NULL END,
		       CASE WHEN i %% 5 = 0 OR i %% 7 = 0 THEN $6::bigint ELSE NULL END,
		       CASE WHEN i %% 5 = 0 OR i %% 7 = 0 THEN 'Bench feedback' ELSE '' END
		FROM generate_series(1, 400) AS i`, schema),
		orgID, teamIDs[:10], staffIDs, draftID, draftPO.ID, reviewerID); err != nil {
		b.Fatalf("seed benchmark approval requests: %v", err)
	}
	if _, err := owner.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.approval_reviews (
			org_id, request_id, reviewer_id, decision, feedback, reviewed_at
		)
		SELECT ar.org_id, ar.id, $2,
		       CASE WHEN ar.status = 'approved' THEN 'approved' ELSE 'rejected' END,
		       ar.decision_feedback, COALESCE(ar.decided_at, NOW())
		FROM %s.approval_requests ar
		WHERE ar.org_id = $1 AND ar.status IN ('approved', 'rejected')`, schema, schema), orgID, reviewerID); err != nil {
		b.Fatalf("seed benchmark approval reviews: %v", err)
	}

	draftHash, err := HashCanonicalJSON(payload)
	if err != nil {
		b.Fatalf("hash benchmark draft payload: %v", err)
	}
	poHash := HashPurchaseOrder(draftPO)
	for _, target := range []struct {
		docType string
		docID   int64
		hash    string
	}{
		{ApprovalDocQuotationDraft, draftID, draftHash},
		{ApprovalDocPurchaseOrder, draftPO.ID, poHash},
	} {
		var requestID int64
		if err := owner.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.approval_requests (
				org_id, team_id, document_type, document_id, document_label,
				content_hash, submitted_by, submitted_at, status,
				decided_at, decided_by, decision_feedback
			) VALUES ($1, $2, $3, $4, 'Benchmark target', $5, $6,
			          NOW() + interval '10 minutes', 'approved', NOW(), $7, 'Looks good')
			RETURNING id`, schema),
			orgID, teamIDs[0], target.docType, target.docID, target.hash,
			staffIDs[0], reviewerID).Scan(&requestID); err != nil {
			b.Fatalf("seed benchmark target approval %s: %v", target.docType, err)
		}
		if _, err := owner.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.approval_reviews (
				org_id, request_id, reviewer_id, decision, feedback, reviewed_at
			) VALUES ($1, $2, $3, 'approved', 'Looks good', NOW())`, schema),
			orgID, requestID, reviewerID); err != nil {
			b.Fatalf("seed benchmark target review %s: %v", target.docType, err)
		}
	}

	for _, table := range []string{
		"users", "teams", "team_members", "quotation_drafts", "quotations",
		"quotation_revisions", "quotation_revision_items", "purchase_orders",
		"purchase_order_items", "purchase_order_item_groups",
		"approval_requests", "approval_reviews",
	} {
		if _, err := owner.Exec(ctx, "ANALYZE "+schema+"."+quoteIdentifier(table)); err != nil {
			b.Fatalf("analyze benchmark table %s: %v", table, err)
		}
	}
	return approvalBenchFixture{
		reviewerID: reviewerID,
		staffID:    staffIDs[0],
		draftID:    draftID,
		poID:       draftPO.ID,
		teamIDs:    teamIDs,
	}
}

func logApprovalBenchPlans(b testing.TB, database *Store, orgID string, fixture approvalBenchFixture) {
	b.Helper()
	ctx := ContextWithOrg(context.Background(), orgID)
	schema := database.configSchema()
	queueClause := fmt.Sprintf(`
		WHERE ar.org_id = $1
		  AND ar.submitted_by <> $2
		  AND ar.team_id IN (
			SELECT tm.team_id
			FROM %s.team_members tm
			WHERE tm.org_id = $1
			  AND tm.user_id = $2
			  AND tm.team_role = 'supervisor'
		  )
		  AND EXISTS (
			SELECT 1
			FROM %s.users ru
			WHERE ru.id = $2
			  AND ru.org_id = $1
			  AND ru.is_active = TRUE
			  AND ru.role IN ('supervisor', 'admin')
		  )`, schema, schema)
	var targetRequestID int64
	if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.approval_requests
		WHERE org_id = $1 AND document_type = $2 AND document_id = $3
		ORDER BY submitted_at DESC, id DESC LIMIT 1`, schema),
		orgID, ApprovalDocQuotationDraft, fixture.draftID).Scan(&targetRequestID); err != nil {
		b.Fatalf("load benchmark target approval id: %v", err)
	}
	plans := []struct {
		name  string
		query string
		args  []any
	}{
		{
			name: "ListTeams teams",
			query: fmt.Sprintf(`
				SELECT id, name, created_at, updated_at
				FROM %s.teams
				WHERE org_id = $1
				ORDER BY LOWER(name), id`, schema),
			args: []any{orgID},
		},
		{
			name: "ListTeams members",
			query: fmt.Sprintf(`
				SELECT tm.team_id, tm.user_id, u.email, u.display_name, u.role, u.is_active,
				       tm.team_role, tm.assigned_at
				FROM %s.team_members tm
				JOIN %s.users u ON u.id = tm.user_id AND u.org_id = tm.org_id
				WHERE tm.org_id = $1
				ORDER BY tm.team_role DESC, LOWER(u.display_name), tm.user_id`, schema, schema),
			args: []any{orgID},
		},
		{
			name: "ListApprovalQueue pending",
			query: fmt.Sprintf(approvalRequestSelect, schema, schema, schema, schema) +
				queueClause + ` AND ar.status = 'pending' ORDER BY ar.submitted_at DESC, ar.id DESC`,
			args: []any{orgID, fixture.reviewerID},
		},
		{
			name: "ListApprovalQueue all",
			query: fmt.Sprintf(approvalRequestSelect, schema, schema, schema, schema) +
				queueClause + ` ORDER BY ar.submitted_at DESC, ar.id DESC`,
			args: []any{orgID, fixture.reviewerID},
		},
		{
			name: "GetDocumentApprovalStatus latest request",
			query: fmt.Sprintf(approvalRequestSelect, schema, schema, schema, schema) + `
				WHERE ar.org_id = $1 AND ar.document_type = $2 AND ar.document_id = $3
				ORDER BY ar.submitted_at DESC, ar.id DESC
				LIMIT 1`,
			args: []any{orgID, ApprovalDocQuotationDraft, fixture.draftID},
		},
		{
			name: "approval reviews",
			query: fmt.Sprintf(`
				SELECT r.id, r.request_id, r.reviewer_id,
				       COALESCE(NULLIF(btrim(COALESCE(u.display_name, '')), ''), COALESCE(u.email, '')),
				       COALESCE(u.email, ''), r.decision, r.feedback, r.reviewed_at
				FROM %s.approval_reviews r
				JOIN %s.users u ON u.id = r.reviewer_id AND u.org_id = r.org_id
				WHERE r.org_id = $1 AND r.request_id = ANY($2)
				ORDER BY r.reviewed_at ASC, r.id ASC`, schema, schema),
			args: []any{orgID, []int64{targetRequestID}},
		},
		{
			name: "GetDocumentApprovalStatus draft payload",
			query: fmt.Sprintf(`
				SELECT o.id, o.name, o.suspended_at IS NOT NULL,
				       cp.org_id IS NOT NULL,
				       COALESCE(cp.approval_required, FALSE),
				       qd.id IS NOT NULL,
				       qd.payload::text
				FROM %s.organizations o
				LEFT JOIN %s.company_profile cp ON cp.org_id = o.id
				LEFT JOIN %s.quotation_drafts qd
				  ON qd.org_id = o.id
				 AND qd.id = $2
				 AND qd.user_id = $3
				WHERE o.id = $1`, schema, schema, schema),
			args: []any{orgID, fixture.draftID, fixture.staffID},
		},
	}
	for _, plan := range plans {
		rows, err := database.pool.Query(ctx,
			"EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) "+plan.query, plan.args...)
		if err != nil {
			b.Fatalf("explain %s: %v", plan.name, err)
		}
		var lines []string
		for rows.Next() {
			var line string
			if err := rows.Scan(&line); err != nil {
				rows.Close()
				b.Fatalf("scan explain %s: %v", plan.name, err)
			}
			lines = append(lines, line)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			b.Fatalf("iterate explain %s: %v", plan.name, err)
		}
		rows.Close()
		b.Logf("EXPLAIN (ANALYZE, BUFFERS) %s:\n%s", plan.name, strings.Join(lines, "\n"))
	}
	var currentUser string
	if err := database.pool.QueryRow(ctx, "SELECT current_user").Scan(&currentUser); err != nil {
		b.Fatalf("check benchmark runtime role: %v", err)
	}
	b.Logf("benchmark runtime role: %s", currentUser)
}
