package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"vera-app/backend/labels"
	"vera-app/backend/poreport"
)

func createIsolatedOrg(t *testing.T, database *Store, name string) string {
	t.Helper()
	var orgID string
	if err := database.pool.QueryRow(context.Background(), fmt.Sprintf(
		`INSERT INTO %s.organizations (name) VALUES ($1) RETURNING id::text`,
		database.configSchema()), name).Scan(&orgID); err != nil {
		t.Fatalf("create organization %q: %v", name, err)
	}
	seedOrgProfile(t, database, orgID, name)
	return orgID
}

func insertSavedTenantPO(
	t *testing.T,
	database *Store,
	orgID string,
	quotation QuotationRecord,
	actorID int64,
	amount int64,
	number, received string,
) int64 {
	t.Helper()
	schema := database.configSchema()
	ctx := context.Background()
	var orderID int64
	if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id, customer_name,
			received_date, currency, tax_zone, tax_category, subtotal_minor,
			discount_minor, ppn_bps, ppn_minor, grand_total_minor,
			printed_subtotal_minor, printed_discount_minor, printed_ppn_minor,
			printed_grand_total_minor, po_number, po_number_key, saved_at, saved_by,
			created_by, updated_by, business_category
		)
		SELECT $1, q.id, 0, 'saved', q.customer_id, 'Tenant customer',
		       $4::date, 'IDR', 'FTZ', '', $5, 0, 0, 0, $5,
		       $5, 0, 0, $5, $6, lower($6), NOW(), $2, $2, $2, 'FM'
		FROM %[1]s.quotations q
		WHERE q.id = $3 AND q.org_id = $1
		RETURNING id`, schema),
		orgID, actorID, quotation.ID, received, amount, number).Scan(&orderID); err != nil {
		t.Fatalf("insert saved tenant PO %s: %v", number, err)
	}
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_items (
			org_id, purchase_order_id, line_number, description,
			quantity_scaled, uom, unit_price_minor, gross_minor, discount_minor, net_minor
		) VALUES ($1, $2, 1, 'Tenant line', 10000, 'Pc', $3, $3, 0, $3)`, schema),
		orgID, orderID, amount); err != nil {
		t.Fatalf("insert saved tenant PO line %s: %v", number, err)
	}
	return orderID
}

func TestTwoTenantIsolationAcrossOrgScopedData(t *testing.T) {
	database := openTestSchema(t, "vera_multi_tenant_isolation")
	ctxA := testOrgCtx(t, database)
	orgA, err := database.RequireOrg(ctxA)
	if err != nil {
		t.Fatalf("org A: %v", err)
	}
	orgB := createIsolatedOrg(t, database, "PT Tenant Beta")
	if orgB == orgA.ID {
		t.Fatal("second organization reused the first organization id")
	}
	ctxB := ContextWithOrg(context.Background(), orgB)

	if _, err := database.ListClients(context.Background()); err == nil {
		t.Error("ListClients without organization context succeeded")
	}
	if _, err := database.ListClients(ContextWithOrg(context.Background(), "00000000-0000-0000-0000-000000000000")); err == nil {
		t.Error("ListClients with an unknown organization succeeded")
	}

	adminA, err := database.CreateUser(ctxA, "tenant-a-admin@example.com", "Admin A", "hash-a", "admin")
	if err != nil {
		t.Fatalf("create admin A: %v", err)
	}
	adminB, err := database.CreateUser(ctxB, "tenant-b-admin@example.com", "Admin B", "hash-b", "admin")
	if err != nil {
		t.Fatalf("create admin B: %v", err)
	}
	staffA, err := database.CreateUser(ctxA, "tenant-a-staff@example.com", "Staff A", "hash-a2", "staff")
	if err != nil {
		t.Fatalf("create staff A: %v", err)
	}
	staffB, err := database.CreateUser(ctxB, "tenant-b-staff@example.com", "Staff B", "hash-b2", "staff")
	if err != nil {
		t.Fatalf("create staff B: %v", err)
	}
	if adminA.OrgID != orgA.ID || adminB.OrgID != orgB || staffA.OrgID != orgA.ID || staffB.OrgID != orgB {
		t.Fatalf("auth users carry wrong organizations: %+v %+v %+v %+v", adminA, adminB, staffA, staffB)
	}
	if _, err := database.CreateUser(ctxA, "tenant-b-staff@example.com", "Duplicate", "hash", "staff"); err == nil {
		t.Error("global unique email allowed a second account")
	}

	usersA, err := database.ListUsers(ctxA)
	if err != nil {
		t.Fatalf("list users A: %v", err)
	}
	if len(usersA) != 2 {
		t.Errorf("org A users = %d; want 2", len(usersA))
	}
	for _, user := range usersA {
		if user.OrgID != orgA.ID {
			t.Errorf("org A listed user %d from %q", user.ID, user.OrgID)
		}
	}
	if _, err := database.GetUserByEmail(ctxA, "tenant-b-staff@example.com"); err == nil {
		t.Error("org A read org B user by email")
	}
	if _, err := database.GetUserByID(ctxA, staffB.ID); err == nil {
		t.Error("org A read org B user by id")
	}
	if err := database.SetUserRole(ctxA, staffB.ID, "admin"); err == nil {
		t.Error("org A changed org B user role")
	}
	if err := database.SetUserActive(ctxA, staffB.ID, false); err == nil {
		t.Error("org A changed org B user active flag")
	}
	if _, err := database.DeleteUser(ctxA, staffB.ID); err == nil {
		t.Error("org A deleted org B user")
	}
	if _, err := database.IssueInviteToken(ctxA, staffB.ID, time.Now().Add(time.Hour)); err == nil {
		t.Error("org A issued an invite for org B user")
	}
	countA, err := database.CountActiveAdmins(ctxA)
	if err != nil || countA != 1 {
		t.Errorf("org A active admins = %d, %v; want 1", countA, err)
	}
	countB, err := database.CountActiveAdmins(ctxB)
	if err != nil || countB != 1 {
		t.Errorf("org B active admins = %d, %v; want 1", countB, err)
	}

	inviteB, err := database.IssueInviteToken(ctxB, staffB.ID, time.Now().Add(time.Hour))
	if err != nil {
		t.Fatalf("issue invite B: %v", err)
	}
	if orgID, found := database.OrgForInviteToken(context.Background(), HashInviteToken(inviteB)); !found || orgID != orgB {
		t.Errorf("OrgForInviteToken = %q/%v; want %q/true", orgID, found, orgB)
	}
	live, err := database.InviteTokenIsLive(context.Background(), inviteB, time.Now())
	if err != nil || !live {
		t.Fatalf("InviteTokenIsLive = %v, %v; want true, nil", live, err)
	}
	if _, err := database.RedeemInviteToken(ctxB, inviteB, "redeemed-hash", time.Now()); err != nil {
		t.Fatalf("RedeemInviteToken: %v", err)
	}
	redeemedB, err := database.GetUserByID(ctxB, staffB.ID)
	if err != nil || redeemedB.PasswordHash != "redeemed-hash" {
		t.Errorf("redeemed user = %v, %v; want new password hash", redeemedB, err)
	}
	if _, err := database.GetUserByID(ctxA, staffB.ID); err == nil {
		t.Error("org A saw the redeemed org B user")
	}

	if err := database.CreateSession(ctxA, adminA.ID, "tenant-a-session", time.Now().Add(time.Hour), time.Now().Add(24*time.Hour), false); err != nil {
		t.Fatalf("create session A: %v", err)
	}
	if err := database.CreateSession(ctxB, adminB.ID, "tenant-b-session", time.Now().Add(time.Hour), time.Now().Add(24*time.Hour), false); err != nil {
		t.Fatalf("create session B: %v", err)
	}
	if orgID, found := database.OrgForLoginEmail(context.Background(), "tenant-b-admin@example.com"); !found || orgID != orgB {
		t.Errorf("OrgForLoginEmail = %q/%v; want %q/true", orgID, found, orgB)
	}
	if orgID, found := database.OrgForSessionToken(context.Background(), "tenant-b-session"); !found || orgID != orgB {
		t.Errorf("OrgForSessionToken = %q/%v; want %q/true", orgID, found, orgB)
	}
	if _, _, err := database.GetSession(ctxA, "tenant-b-session", time.Now()); err == nil {
		t.Error("org A validated org B session")
	}
	sessionUserB, _, err := database.GetSession(ctxB, "tenant-b-session", time.Now())
	if err != nil || sessionUserB.OrgID != orgB {
		t.Errorf("org B session = %+v, %v; want org %q", sessionUserB, err, orgB)
	}

	emailRequestA, err := database.RequestEmailChange(ctxA, staffA.ID, "tenant-a-new@example.com")
	if err != nil {
		t.Fatalf("request email change A: %v", err)
	}
	emailRequestB, err := database.RequestEmailChange(ctxB, staffB.ID, "tenant-b-new@example.com")
	if err != nil {
		t.Fatalf("request email change B: %v", err)
	}
	requestsA, err := database.ListEmailChangeRequests(ctxA)
	if err != nil || len(requestsA) != 1 || requestsA[0].ID != emailRequestA.ID {
		t.Errorf("org A email change requests = %+v, %v; want only org A", requestsA, err)
	}
	if _, err := database.DecideEmailChange(ctxA, emailRequestB.ID, adminA.ID, true); err == nil {
		t.Error("org A decided org B email change request")
	}
	if _, err := database.RequestEmailChange(ctxA, staffA.ID, "tenant-b-staff@example.com"); err == nil {
		t.Error("org A requested an email already used globally")
	}
	if _, err := database.DecideEmailChange(ctxA, emailRequestA.ID, adminA.ID, true); err != nil {
		t.Fatalf("approve org A email change: %v", err)
	}
	if _, err := database.GetUserByEmail(ctxA, "tenant-a-new@example.com"); err != nil {
		t.Errorf("org A renamed user missing: %v", err)
	}
	if _, err := database.GetUserByEmail(ctxB, "tenant-a-new@example.com"); err == nil {
		t.Error("org B saw org A renamed user")
	}

	deletionA, err := database.RequestDeletion(ctxA, staffA.ID)
	if err != nil {
		t.Fatalf("request deletion A: %v", err)
	}
	deletionB, err := database.RequestDeletion(ctxB, staffB.ID)
	if err != nil {
		t.Fatalf("request deletion B: %v", err)
	}
	pendingA, err := database.ListDeletionRequests(ctxA)
	if err != nil || len(pendingA) != 1 || pendingA[0].ID != deletionA.ID {
		t.Errorf("org A deletion requests = %+v, %v; want only org A", pendingA, err)
	}
	if _, err := database.DecideDeletion(ctxA, deletionB.ID, adminA.ID, true); err == nil {
		t.Error("org A decided org B deletion request")
	}
	adminDeletionB, err := database.RequestDeletion(ctxB, adminB.ID)
	if err != nil {
		t.Fatalf("request deletion B admin: %v", err)
	}
	if _, err := database.DecideDeletion(ctxB, adminDeletionB.ID, adminB.ID, true); err == nil {
		t.Error("org B removed its last active admin while org A had an admin")
	}
	if _, err := database.DecideDeletion(ctxA, deletionA.ID, adminA.ID, true); err != nil {
		t.Fatalf("approve org A deletion: %v", err)
	}
	if _, err := database.GetUserByID(ctxB, deletionB.UserID); err != nil {
		t.Errorf("org B deletion target vanished: %v", err)
	}

	seededA := mustSeededClient(t, database, ctxA, 2)
	if _, err := database.UpdateClient(ctxA, seededA.ID, "PT. Infineon Technologies Batam", seededA.PrimaryAddress); err != nil {
		t.Fatalf("refresh org A seeded client: %v", err)
	}
	clientB2, err := database.CreateClient(ctxB, 2, "PT. Infineon Technologies Batam", "Beta Address")
	if err != nil {
		t.Fatalf("create org B client code 2: %v", err)
	}
	if clientB2.Code != 2 || clientB2.PrimaryAddress != "Beta Address" {
		t.Fatalf("org B client code 2 = %+v", clientB2)
	}
	refA, err := database.GetCustomerByCode(ctxA, 2)
	if err != nil || refA.Address != seededA.PrimaryAddress {
		t.Errorf("org A client code 2 = %+v, %v; want own address", refA, err)
	}
	refB, err := database.GetCustomerByCode(ctxB, 2)
	if err != nil || refB.Address != "Beta Address" {
		t.Errorf("org B client code 2 = %+v, %v; want Beta Address", refB, err)
	}
	clientA90, err := database.CreateClient(ctxA, 90, "Tenant A Client", "Alpha Street")
	if err != nil {
		t.Fatalf("create org A client 90: %v", err)
	}
	clientB90, err := database.CreateClient(ctxB, 90, "Tenant B Client", "Beta Street")
	if err != nil {
		t.Fatalf("create org B client 90: %v", err)
	}
	if clientB90.Code != 90 || clientB90.PrimaryAddress != "Beta Street" {
		t.Fatalf("org B client 90 = %+v", clientB90)
	}
	clientA95, err := database.CreateClient(ctxA, 95, "Tenant A Only", "Alpha Only")
	if err != nil {
		t.Fatalf("create org A client 95: %v", err)
	}
	if clientA95.Code != 95 {
		t.Fatalf("org A client 95 = %+v", clientA95)
	}
	if _, err := database.GetClientByID(ctxB, clientA90.ID); err == nil {
		t.Error("org B read org A client")
	}
	if _, err := database.UpdateClient(ctxB, clientA90.ID, "Hijacked", "Street"); err == nil {
		t.Error("org B updated org A client")
	}
	if _, err := database.DeleteClient(ctxB, clientA90.ID); err == nil {
		t.Error("org B deleted org A client")
	}
	if _, err := database.GetCustomerByCode(ctxB, 95); err == nil {
		t.Error("org B resolved org A only client code")
	}
	clientsA, err := database.ListClients(ctxA)
	if err != nil {
		t.Fatalf("list clients A: %v", err)
	}
	clientsB, err := database.ListClients(ctxB)
	if err != nil {
		t.Fatalf("list clients B: %v", err)
	}
	if !containsClientCode(clientsA, 95) || containsClientCode(clientsA, 3) && len(clientsA) == len(clientsB) {
		t.Errorf("org A clients = %+v; want its own codes", clientsA)
	}
	if containsClientCode(clientsB, 95) {
		t.Errorf("org B clients = %+v; leaked org A code 95", clientsB)
	}
	if !containsClientCode(clientsA, 2) || !containsClientCode(clientsB, 2) ||
		!containsClientCode(clientsA, 90) || !containsClientCode(clientsB, 90) {
		t.Errorf("clients code isolation failed: A=%+v B=%+v", clientsA, clientsB)
	}

	profileA, err := database.UpdateCompanyGeneral(ctxA, CompanyProfile{
		LegalName: "PT Alpha Tenant", Address: "Alpha Address", Currency: "IDR",
	})
	if err != nil {
		t.Fatalf("update org A profile: %v", err)
	}
	profileB, err := database.UpdateCompanyGeneral(ctxB, CompanyProfile{
		LegalName: "PT Beta Tenant", Address: "Beta Address", Currency: "USD",
	})
	if err != nil {
		t.Fatalf("update org B profile: %v", err)
	}
	storedA, err := database.GetCompanyProfile(ctxA)
	if err != nil || storedA.LegalName != profileA.LegalName || storedA.LegalName == profileB.LegalName {
		t.Errorf("stored profile A = %+v, %v; want %q", storedA, err, profileA.LegalName)
	}
	storedB, err := database.GetCompanyProfile(ctxB)
	if err != nil || storedB.LegalName != profileB.LegalName || storedB.Currency != "USD" {
		t.Errorf("stored profile B = %+v, %v; want %q/USD", storedB, err, profileB.LegalName)
	}
	if _, err := database.UpdateCompanyUnits(ctxB, []CompanyUnit{
		{Value: "Lot", Label: "Lot Beta"},
		{Value: "Pc", Label: "Pc Beta"},
	}, "Lot"); err != nil {
		t.Fatalf("update org B units: %v", err)
	}
	unitsA, err := database.GetCompanyUnits(ctxA)
	if err != nil {
		t.Fatalf("get units A: %v", err)
	}
	unitsB, err := database.GetCompanyUnits(ctxB)
	if err != nil {
		t.Fatalf("get units B: %v", err)
	}
	if len(unitsB) != 2 || unitsB[0].Label != "Lot Beta" {
		t.Errorf("org B units = %+v; want two Beta units", unitsB)
	}
	for _, unit := range unitsA {
		if unit.Label == "Lot Beta" || unit.Label == "Pc Beta" {
			t.Errorf("org A unit was altered by org B: %+v", unitsA)
		}
	}
	if len(unitsA) <= len(unitsB) {
		t.Errorf("org A units = %d; want seeded full list", len(unitsA))
	}
	if _, err := database.UpdateCompanyLabels(ctxA, []labels.CompanyLabel{{Key: "docTitle", Value: "ALPHA"}}); err != nil {
		t.Fatalf("update org A labels: %v", err)
	}
	if _, err := database.UpdateCompanyLabels(ctxB, []labels.CompanyLabel{{Key: "docTitle", Value: "BETA"}}); err != nil {
		t.Fatalf("update org B labels: %v", err)
	}
	labelsA, err := database.GetCompanyLabels(ctxA)
	if err != nil || labelsA.DocTitle != "ALPHA" {
		t.Errorf("org A labels = %+v, %v; want ALPHA", labelsA, err)
	}
	labelsB, err := database.GetCompanyLabels(ctxB)
	if err != nil || labelsB.DocTitle != "BETA" {
		t.Errorf("org B labels = %+v, %v; want BETA", labelsB, err)
	}
	if _, err := database.UpdateQuotationTheme(ctxA, "#112233", "#223344", "#334455", "#111111"); err != nil {
		t.Fatalf("update org A theme: %v", err)
	}
	if _, err := database.UpdateQuotationTheme(ctxB, "#AABBCC", "#BBCCDD", "#CCDDEE", "#222222"); err != nil {
		t.Fatalf("update org B theme: %v", err)
	}
	profileA, err = database.GetCompanyProfile(ctxA)
	if err != nil || profileA.ThemeQDeep != "#112233" {
		t.Errorf("org A theme moved: %+v, %v", profileA, err)
	}
	profileB, err = database.GetCompanyProfile(ctxB)
	if err != nil || profileB.ThemeQDeep != "#AABBCC" {
		t.Errorf("org B theme moved: %+v, %v", profileB, err)
	}
	if _, err := database.SetCompanyLogo(ctxB, []byte("beta-logo"), "image/png"); err != nil {
		t.Fatalf("set org B logo: %v", err)
	}
	if profileA, err = database.GetCompanyProfile(ctxA); err != nil || profileA.HasLogo {
		t.Errorf("org A logo = %+v, %v; org B logo leaked", profileA, err)
	}
	if profileB, err = database.GetCompanyProfile(ctxB); err != nil || !profileB.HasLogo {
		t.Errorf("org B logo = %+v, %v; want logo", profileB, err)
	}

	seqA, warnA, err := database.NextQuoteSequence(ctxA, 5, 30)
	if err != nil || warnA || seqA != 1 {
		t.Fatalf("org A sequence = %d/%v/%v; want 1/false/nil", seqA, warnA, err)
	}
	seqB, warnB, err := database.NextQuoteSequence(ctxB, 5, 30)
	if err != nil || warnB || seqB != 1 {
		t.Fatalf("org B sequence = %d/%v/%v; want 1/false/nil", seqB, warnB, err)
	}

	quoteA := seedQuotationInOrg(t, database, ctxA, 2, "PT. Infineon Technologies Batam", "Alpha quote", 100, 1000)
	quoteB := seedQuotationInOrg(t, database, ctxB, 2, "PT. Infineon Technologies Batam", "Beta quote", 200, 2000)
	if quoteA.QuoteNumber != quoteB.QuoteNumber {
		t.Errorf("same customer code quote numbers = %q vs %q; want independent identical sequences",
			quoteA.QuoteNumber, quoteB.QuoteNumber)
	}
	if quoteA.UUID == quoteB.UUID {
		t.Error("two organizations received the same quotation UUID")
	}
	uuidA, err := database.GetQuotationUUIDByNumber(ctxA, quoteA.QuoteNumber)
	if err != nil || uuidA != quoteA.UUID {
		t.Errorf("org A quote uuid = %q, %v; want %q", uuidA, err, quoteA.UUID)
	}
	uuidB, err := database.GetQuotationUUIDByNumber(ctxB, quoteB.QuoteNumber)
	if err != nil || uuidB != quoteB.UUID {
		t.Errorf("org B quote uuid = %q, %v; want %q", uuidB, err, quoteB.UUID)
	}
	if _, err := database.GetQuotation(ctxA, quoteB.ID, nil); err == nil {
		t.Error("org A read org B quotation")
	}
	if _, err := database.GetQuotation(ctxB, quoteA.ID, nil); err == nil {
		t.Error("org B read org A quotation")
	}
	if _, err := database.ListRevisionNumbers(ctxA, quoteB.ID); err != nil {
		t.Errorf("cross-org revision list error = %v", err)
	} else if revisions, _ := database.ListRevisionNumbers(ctxA, quoteB.ID); len(revisions) != 0 {
		t.Errorf("org A saw org B revisions %v", revisions)
	}
	listA, err := database.ListQuotations(ctxA)
	if err != nil || len(listA) != 1 || listA[0].ID != quoteA.ID {
		t.Errorf("org A quotations = %+v, %v; want only %d", listA, err, quoteA.ID)
	}
	listB, err := database.ListQuotations(ctxB)
	if err != nil || len(listB) != 1 || listB[0].ID != quoteB.ID {
		t.Errorf("org B quotations = %+v, %v; want only %d", listB, err, quoteB.ID)
	}
	pageB, err := database.ListQuotationsPage(ctxA, ListQuery{Page: 1, PageSize: 10, Search: "Beta"})
	if err != nil || pageB.Total != 0 {
		t.Errorf("org A search saw org B quotation: %+v, %v", pageB, err)
	}
	metaB, err := database.GetQuotationRevisionMetaByNumber(ctxB, quoteB.QuoteNumber, 0)
	if err != nil || metaB.QuotationID != quoteB.ID {
		t.Errorf("org B meta = %+v, %v; want quotation %d", metaB, err, quoteB.ID)
	}
	adminA, err = database.GetUserByID(ctxA, adminA.ID)
	if err != nil {
		t.Fatalf("reload admin A: %v", err)
	}
	if _, err := database.CloseQuotation(ctxA, quoteB.ID, "cross tenant close", adminA.ID); err == nil {
		t.Error("org A closed org B quotation")
	}
	if _, err := database.CloseQuotation(ctxA, quoteA.ID, "own close", adminA.ID); err != nil {
		t.Fatalf("close own quotation: %v", err)
	}
	if err := database.AttachDocument(ctxA, quoteB.ID, 0, []byte("pdf"), ""); err == nil {
		t.Error("org A attached a document to org B quotation")
	}
	if _, err := database.ReopenQuotation(ctxA, quoteA.ID, adminA.ID); err != nil {
		t.Fatalf("reopen own quotation: %v", err)
	}
	if _, err := database.GetRevisionEvidenceByShortID(ctxA, quoteB.ShortID); err == nil {
		t.Error("org A read org B revision evidence by short id")
	}
	evidenceB, err := database.GetRevisionEvidenceByShortID(ctxB, quoteB.ShortID)
	if err != nil || evidenceB.OrgID != orgB {
		t.Errorf("org B evidence = %+v, %v; want org %q", evidenceB, err, orgB)
	}
	if err := database.SaveRevisionSignature(ctxA, quoteB.ShortID, "sig", "key", "digest"); err == nil {
		t.Error("org A signed org B revision")
	}
	if orgID, found := database.OrgForVerificationShortID(context.Background(), quoteB.ShortID); !found || orgID != orgB {
		t.Errorf("OrgForVerificationShortID = %q/%v; want %q/true", orgID, found, orgB)
	}

	code2 := int64(2)
	code95 := int64(95)
	draftA, err := database.CreateDraft(ctxA, adminA.ID, "Alpha draft", "Alpha subject", "PT. Infineon Technologies Batam",
		&code2, 1, "IDR", json.RawMessage(`{"tenant":"A"}`))
	if err != nil {
		t.Fatalf("create draft A: %v", err)
	}
	draftA95, err := database.CreateDraft(ctxA, adminA.ID, "Alpha 95", "Alpha 95", "Tenant A Only",
		&code95, 1, "IDR", json.RawMessage(`{"tenant":"A"}`))
	if err != nil {
		t.Fatalf("create draft A 95: %v", err)
	}
	draftB, err := database.CreateDraft(ctxB, adminB.ID, "Beta draft", "Beta subject", "PT. Infineon Technologies Batam",
		&code2, 1, "IDR", json.RawMessage(`{"tenant":"B"}`))
	if err != nil {
		t.Fatalf("create draft B: %v", err)
	}
	if _, err := database.CreateDraft(ctxB, adminB.ID, "Bad", "Bad", "Tenant A Only",
		&code95, 1, "IDR", json.RawMessage(`{"tenant":"B"}`)); !errors.Is(err, ErrDraftCustomerUnknown) {
		t.Errorf("org B draft with org A client code = %v; want ErrDraftCustomerUnknown", err)
	}
	if _, err := database.GetDraft(ctxA, draftB.ID, adminB.ID); !errors.Is(err, ErrDraftNotFound) {
		t.Errorf("org A read org B draft = %v; want ErrDraftNotFound", err)
	}
	if _, err := database.GetDraft(ctxA, draftA.ID, adminB.ID); !errors.Is(err, ErrDraftNotFound) {
		t.Errorf("foreign user read org A draft = %v; want ErrDraftNotFound", err)
	}
	draftsA, err := database.ListDrafts(ctxA, adminA.ID)
	if err != nil || len(draftsA) != 2 {
		t.Errorf("org A drafts = %+v, %v; want 2", draftsA, err)
	}
	if drafts, err := database.ListDrafts(ctxB, adminA.ID); err != nil || len(drafts) != 0 {
		t.Errorf("org B listed org A owner drafts = %+v, %v; want none", drafts, err)
	}
	if page, err := database.ListDraftsPage(ctxA, adminB.ID, ListQuery{Page: 1, PageSize: 10}); err != nil || page.Total != 0 {
		t.Errorf("org A page listed org B drafts = %+v, %v; want none", page, err)
	}
	if err := database.DeleteDraft(ctxA, draftB.ID, adminB.ID); !errors.Is(err, ErrDraftNotFound) {
		t.Errorf("org A deleted org B draft = %v; want ErrDraftNotFound", err)
	}
	if _, err := database.UpdateDraft(ctxA, draftB.ID, adminB.ID, "hijack", "hijack", "", nil, 1, json.RawMessage(`{}`)); !errors.Is(err, ErrDraftNotFound) {
		t.Errorf("org A updated org B draft = %v; want ErrDraftNotFound", err)
	}
	if err := database.DeleteUserDrafts(ctxA, adminB.ID); err != nil {
		t.Fatalf("delete org A user drafts: %v", err)
	}
	if _, err := database.GetDraft(ctxB, draftB.ID, adminB.ID); err != nil {
		t.Errorf("org A draft cleanup removed org B draft: %v", err)
	}
	_ = draftA95

	now := time.Now()
	poA := insertSavedTenantPO(t, database, orgA.ID, quoteA, adminA.ID, 300, "PO-ALPHA-1", companyToday(now).Format(time.DateOnly))
	poB := insertSavedTenantPO(t, database, orgB, quoteB, adminB.ID, 700, "PO-BETA-1", companyToday(now).Format(time.DateOnly))
	homeA, err := database.GetHomeSummary(ctxA, "", now)
	if err != nil {
		t.Fatalf("home A: %v", err)
	}
	homeB, err := database.GetHomeSummary(ctxB, "", now)
	if err != nil {
		t.Fatalf("home B: %v", err)
	}
	if homeA.QuotationsIssued != 1 || homeA.QuotedAmountMinor != 1000 {
		t.Errorf("org A home = %+v; want 1 quotation / 1000", homeA)
	}
	if homeB.QuotationsIssued != 1 || homeB.QuotedAmountMinor != 2000 {
		t.Errorf("org B home = %+v; want 1 quotation / 2000", homeB)
	}
	if homeA.PurchaseOrdersReceived != 1 || homeB.PurchaseOrdersReceived != 1 {
		t.Errorf("home PO counts = %d/%d; want 1/1", homeA.PurchaseOrdersReceived, homeB.PurchaseOrdersReceived)
	}
	if homeA.PurchaseOrdersReceived == 2 || homeB.PurchaseOrdersReceived == 2 {
		t.Errorf("home summary leaked a foreign PO: %+v / %+v", homeA, homeB)
	}

	draftPOA, err := database.CreatePurchaseOrderDraft(ctxA, PurchaseOrderCreate{
		QuotationID: quoteA.ID, RevisionNumber: 0, CreatedBy: adminA.ID,
	})
	if err != nil {
		t.Fatalf("create draft PO A: %v", err)
	}
	draftPOB, err := database.CreatePurchaseOrderDraft(ctxB, PurchaseOrderCreate{
		QuotationID: quoteB.ID, RevisionNumber: 0, CreatedBy: adminB.ID,
	})
	if err != nil {
		t.Fatalf("create draft PO B: %v", err)
	}
	if _, err := database.GetPurchaseOrder(ctxA, draftPOB.ID); !errors.Is(err, ErrPurchaseOrderNotFound) {
		t.Errorf("org A read org B purchase order = %v; want ErrPurchaseOrderNotFound", err)
	}
	if _, err := database.UpdatePurchaseOrderDraft(ctxA, PurchaseOrderUpdate{
		ID: draftPOB.ID, ExpectedVersion: draftPOB.Version, UpdatedBy: adminA.ID,
		Items: draftPOB.Items, BusinessCategory: "FM",
	}); err == nil {
		t.Error("org A updated org B purchase order")
	}
	poListA, err := database.ListPurchaseOrders(ctxA, PurchaseOrderListQuery{Page: 1})
	if err != nil || !purchaseOrderListContains(poListA, poA) || purchaseOrderListContains(poListA, poB) ||
		purchaseOrderListContains(poListA, draftPOB.ID) {
		t.Errorf("org A purchase orders = %+v, %v; want own %d and draft %d only", poListA, err, poA, draftPOA.ID)
	}
	poListB, err := database.ListPurchaseOrders(ctxB, PurchaseOrderListQuery{Page: 1})
	if err != nil || !purchaseOrderListContains(poListB, poB) || purchaseOrderListContains(poListB, poA) ||
		purchaseOrderListContains(poListB, draftPOA.ID) {
		t.Errorf("org B purchase orders = %+v, %v; want own %d and draft %d only", poListB, err, poB, draftPOB.ID)
	}
	_ = draftPOA
	sourcesA, _, err := database.ListPOSourceQuotations(ctxA, 1, "", false, 0)
	if err != nil {
		t.Fatalf("list po sources A: %v", err)
	}
	for _, row := range sourcesA {
		if row.ID == quoteB.ID {
			t.Errorf("org A po-sources listed org B quotation %d", quoteB.ID)
		}
	}
	if _, err := database.ListPOSourceRevisions(ctxA, quoteB.ID); !errors.Is(err, ErrPOSourceNotFound) {
		t.Errorf("org A read org B po source revisions = %v; want ErrPOSourceNotFound", err)
	}
	validation, err := database.ValidatePOSource(ctxA, quoteB.ID, 0)
	if err != nil || validation.Valid || validation.Reason != POSourceReasonQuotationNotFound {
		t.Errorf("org A validated org B po source = %+v, %v; want not found", validation, err)
	}
	if _, err := database.GetPOSourceOccupancy(ctxA, quoteB.ID); !errors.Is(err, ErrPOSourceNotFound) {
		t.Errorf("org A occupancy of org B source = %v; want ErrPOSourceNotFound", err)
	}
	from := companyToday(now)
	to := from.AddDate(0, 1, 0)
	reportA, err := database.ReportPurchaseOrders(ctxA, poreport.Query{
		From: from.Format(time.DateOnly), To: to.Format(time.DateOnly),
		Bucket: poreport.BucketMonth, Category: poreport.CategoryAll, Currency: "IDR",
	}, now)
	if err != nil {
		t.Fatalf("report A: %v", err)
	}
	reportB, err := database.ReportPurchaseOrders(ctxB, poreport.Query{
		From: from.Format(time.DateOnly), To: to.Format(time.DateOnly),
		Bucket: poreport.BucketMonth, Category: poreport.CategoryAll, Currency: "IDR",
	}, now)
	if err != nil {
		t.Fatalf("report B: %v", err)
	}
	if reportA.Totals.PoCount != 1 || reportA.Totals.AmountMinor != 300 {
		t.Errorf("org A report = %+v; want 1 PO / 300", reportA.Totals)
	}
	if reportB.Totals.PoCount != 1 || reportB.Totals.AmountMinor != 700 {
		t.Errorf("org B report = %+v; want 1 PO / 700", reportB.Totals)
	}
	fulfillA, err := database.ReportPurchaseOrderFulfillment(ctxA, poreport.FulfillmentQuery{
		Currency: "IDR", Status: "all", Page: 1, PageSize: 100,
	}, now)
	if err != nil {
		t.Fatalf("fulfillment A: %v", err)
	}
	fulfillB, err := database.ReportPurchaseOrderFulfillment(ctxB, poreport.FulfillmentQuery{
		Currency: "IDR", Status: "all", Page: 1, PageSize: 100,
	}, now)
	if err != nil {
		t.Fatalf("fulfillment B: %v", err)
	}
	if fulfillA.Total != 1 || fulfillA.Quotations[0].QuotationID != quoteA.ID {
		t.Errorf("org A fulfillment = %+v; want only quotation %d", fulfillA, quoteA.ID)
	}
	if fulfillB.Total != 1 || fulfillB.Quotations[0].QuotationID != quoteB.ID {
		t.Errorf("org B fulfillment = %+v; want only quotation %d", fulfillB, quoteB.ID)
	}

	if _, err := database.PreviewDeletion(ctxA, DeletionPreviewInput{
		TargetType: DeletionTargetQuotation, TargetID: quoteB.ID, ActorID: adminA.ID,
	}); !errors.Is(err, ErrDeletionTargetNotFound) {
		t.Errorf("org A preview deletion of org B quotation = %v; want ErrDeletionTargetNotFound", err)
	}
	if _, err := database.ConfirmDeletion(ctxA, DeletionConfirmInput{
		TargetType: DeletionTargetQuotation, TargetID: quoteB.ID, Scope: DeletionScopeRecord,
		Reason: "cross tenant", TypedNumber: quoteB.QuoteNumber,
		ExpectedFingerprint: "v1", ActorID: adminA.ID,
	}); !errors.Is(err, ErrDeletionTargetNotFound) {
		t.Errorf("org A deleted org B quotation = %v; want ErrDeletionTargetNotFound", err)
	}
	if _, err := database.GetQuotation(ctxB, quoteB.ID, nil); err != nil {
		t.Errorf("org B quotation vanished after org A delete attempt: %v", err)
	}
}

func mustSeededClient(t *testing.T, database *Store, ctx context.Context, code int16) ManagedClient {
	t.Helper()
	clients, err := database.ListClients(ctx)
	if err != nil {
		t.Fatalf("list clients: %v", err)
	}
	for _, client := range clients {
		if client.Code == code {
			return client
		}
	}
	t.Fatalf("client code %d not found", code)
	return ManagedClient{}
}

func purchaseOrderListContains(page PurchaseOrderListPage, id int64) bool {
	for _, row := range page.Rows {
		if row.ID == id {
			return true
		}
	}
	return false
}

func containsClientCode(clients []ManagedClient, code int16) bool {
	for _, client := range clients {
		if client.Code == code {
			return true
		}
	}
	return false
}
