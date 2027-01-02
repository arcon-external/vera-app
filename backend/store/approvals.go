package store

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

var (
	ErrApprovalNotFound        = errors.New("approval request not found")
	ErrApprovalForbidden       = errors.New("approval decision not allowed")
	ErrApprovalNoSupervisor    = errors.New("no supervisor available for approval")
	ErrApprovalRequired        = errors.New("approval is required before this action")
	ErrApprovalPending         = errors.New("approval is pending")
	ErrApprovalRejected        = errors.New("approval was rejected")
	ErrApprovalStale           = errors.New("approval is stale")
	ErrApprovalInvalidDecision = errors.New("invalid approval decision")
	ErrApprovalInvalidDocument = errors.New("invalid approval document")
)

const (
	ApprovalDocQuotationDraft = "quotation_draft"
	ApprovalDocPurchaseOrder  = "purchase_order"

	ApprovalStatusPending  = "pending"
	ApprovalStatusApproved = "approved"
	ApprovalStatusRejected = "rejected"
	ApprovalStatusStale    = "stale"
)

type ApprovalReview struct {
	ID            int64
	RequestID     int64
	ReviewerID    int64
	ReviewerName  string
	ReviewerEmail string
	Decision      string
	Feedback      string
	ReviewedAt    time.Time
}

type ApprovalRequest struct {
	ID               int64
	TeamID           *int64
	TeamName         string
	DocumentType     string
	DocumentID       int64
	DocumentLabel    string
	ContentHash      string
	SubmittedBy      int64
	SubmitterName    string
	SubmitterEmail   string
	SubmittedAt      time.Time
	Status           string
	DecidedAt        *time.Time
	DecidedBy        *int64
	DeciderName      string
	DecisionFeedback string
	Reviews          []ApprovalReview
}

type DocumentApprovalStatus struct {
	ApprovalRequired   bool
	EffectiveStatus    string
	CurrentContentHash string
	Latest             *ApprovalRequest
}

type approvalQuerier interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

type approvalRow interface {
	Scan(...any) error
}

func HashCanonicalJSON(raw json.RawMessage) (string, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return "", fmt.Errorf("decode canonical json: %w", err)
	}
	payload, err := canonicalJSONBytes(value)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(payload)
	return hex.EncodeToString(sum[:]), nil
}

func canonicalJSONBytes(value any) ([]byte, error) {
	var buffer bytes.Buffer
	if err := writeCanonicalJSON(&buffer, value); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

func writeCanonicalJSON(buffer *bytes.Buffer, value any) error {
	switch typed := value.(type) {
	case nil:
		buffer.WriteString("null")
	case bool:
		if typed {
			buffer.WriteString("true")
		} else {
			buffer.WriteString("false")
		}
	case string:
		encoded, err := json.Marshal(typed)
		if err != nil {
			return err
		}
		buffer.Write(encoded)
	case json.Number:
		buffer.WriteString(typed.String())
	case []any:
		buffer.WriteByte('[')
		for index, element := range typed {
			if index > 0 {
				buffer.WriteByte(',')
			}
			if err := writeCanonicalJSON(buffer, element); err != nil {
				return err
			}
		}
		buffer.WriteByte(']')
	case map[string]any:
		keys := make([]string, 0, len(typed))
		for key := range typed {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		buffer.WriteByte('{')
		for index, key := range keys {
			if index > 0 {
				buffer.WriteByte(',')
			}
			encodedKey, err := json.Marshal(key)
			if err != nil {
				return err
			}
			buffer.Write(encodedKey)
			buffer.WriteByte(':')
			if err := writeCanonicalJSON(buffer, typed[key]); err != nil {
				return err
			}
		}
		buffer.WriteByte('}')
	default:
		encoded, err := json.Marshal(typed)
		if err != nil {
			return err
		}
		buffer.Write(encoded)
	}
	return nil
}

func hashCanonicalValue(value any) string {
	payload, err := canonicalJSONBytes(value)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(payload)
	return hex.EncodeToString(sum[:])
}

func approvalDatePointer(value *time.Time) any {
	if value == nil {
		return nil
	}
	return normalizeDate(value).Format("2006-01-02")
}

func approvalDateValue(value time.Time) any {
	if value.IsZero() {
		return nil
	}
	return normalizeDate(&value).Format("2006-01-02")
}

func approvalOptionalInt(value *int) any {
	if value == nil {
		return nil
	}
	return int64(*value)
}

func HashPurchaseOrder(order PurchaseOrder) string {
	groupIndexByID := make(map[int64]int, len(order.AggregateGroups))
	groups := make([]any, 0, len(order.AggregateGroups))
	for index, group := range order.AggregateGroups {
		if group.ID != 0 {
			groupIndexByID[group.ID] = index + 1
		}
		groups = append(groups, map[string]any{
			"title":                     group.Title,
			"ordered_quantity_scaled":   group.OrderedQuantityScaled,
			"ordered_uom":               group.OrderedUoM,
			"show_children_to_customer": group.ShowChildrenToCustomer,
		})
	}
	items := make([]any, 0, len(order.Items))
	for index, item := range order.Items {
		lineNumber := item.LineNumber
		if lineNumber < 1 {
			lineNumber = index + 1
		}
		lineKind := item.LineKind
		if lineKind == "" {
			lineKind = PurchaseOrderLineKindQuotation
		}
		groupIndex := item.AggregateGroupIndex
		if groupIndex == 0 && item.AggregateGroupID != 0 {
			groupIndex = groupIndexByID[item.AggregateGroupID]
		}
		descriptionLines := make([]string, len(item.DescriptionLines))
		copy(descriptionLines, item.DescriptionLines)
		items = append(items, map[string]any{
			"line_number":           lineNumber,
			"quotation_item_no":     approvalOptionalInt(item.QuotationItemNo),
			"quotation_sub_no":      approvalOptionalInt(item.QuotationSubNo),
			"line_kind":             lineKind,
			"description":           item.Description,
			"quantity_scaled":       item.QuantityScaled,
			"uom":                   item.UoM,
			"unit_price_minor":      item.UnitPriceMinor,
			"discount_enabled":      item.DiscountEnabled,
			"discount_percent":      int64(item.DiscountPercent),
			"gross_minor":           item.GrossMinor,
			"discount_minor":        item.DiscountMinor,
			"net_minor":             item.NetMinor,
			"group_key":             item.GroupKey,
			"parent_description":    item.ParentDescription,
			"description_lines":     descriptionLines,
			"aggregate_group_index": groupIndex,
		})
	}
	var lateDaysPast any
	if order.LateValidityDaysPast != nil {
		lateDaysPast = int64(*order.LateValidityDaysPast)
	}
	businessCategory := strings.TrimSpace(order.BusinessCategory)
	if businessCategory == "" {
		businessCategory = PurchaseOrderBusinessCategoryOthers
	}
	payload := map[string]any{
		"quote_number":                order.QuoteNumber,
		"quotation_id":                order.QuotationID,
		"source_revision":             int64(order.SourceRevision),
		"customer_id":                 order.CustomerID,
		"customer_name":               order.CustomerName,
		"billing_address":             order.BillingAddress,
		"delivery_address":            order.DeliveryAddress,
		"ship_to_code":                order.ShipToCode,
		"contact_email":               order.ContactEmail,
		"contact_phone":               order.ContactPhone,
		"po_number":                   order.PONumber,
		"incoterms":                   strings.TrimSpace(order.Incoterms),
		"payment_terms":               order.PaymentTerms,
		"currency":                    order.Currency,
		"tax_zone":                    order.TaxZone,
		"tax_type":                    order.TaxType,
		"service_category":            order.ServiceCategory,
		"tax_category":                order.TaxCategory,
		"business_category":           businessCategory,
		"po_date":                     approvalDatePointer(order.PODate),
		"received_date":               approvalDateValue(order.ReceivedDate),
		"requested_delivery_date":     approvalDatePointer(order.RequestedDeliveryDate),
		"discount_percent":            int64(order.DiscountPercent),
		"ppn_bps":                     int64(order.PpnBps),
		"subtotal_minor":              order.SubtotalMinor,
		"discount_minor":              order.DiscountMinor,
		"ppn_minor":                   order.PpnMinor,
		"adjustment_minor":            order.AdjustmentMinor,
		"adjustment_reason":           order.AdjustmentReason,
		"grand_total_minor":           order.GrandTotalMinor,
		"printed_subtotal_minor":      order.PrintedSubtotalMinor,
		"printed_discount_minor":      order.PrintedDiscountMinor,
		"printed_ppn_minor":           order.PrintedPpnMinor,
		"printed_grand_total_minor":   order.PrintedGrandTotalMinor,
		"late_validity_accepted":      order.LateValidityAcceptedAt != nil,
		"late_validity_days_past":     lateDaysPast,
		"late_validity_note":          order.LateValidityNote,
		"late_validity_received_date": approvalDatePointer(order.LateValidityReceivedDate),
		"late_validity_valid_until":   approvalDatePointer(order.LateValidityValidUntil),
		"groups":                      groups,
		"items":                       items,
	}
	return hashCanonicalValue(payload)
}

func purchaseOrderForFinalApproval(
	stored PurchaseOrder,
	input PurchaseOrderFinalize,
	calculation PurchaseOrderCalc,
	lines []PurchaseOrderItem,
	received time.Time,
	lateState lateValidityState,
) PurchaseOrder {
	order := stored
	order.PONumber = input.PONumber
	order.BillingAddress = input.BillingAddress
	order.DeliveryAddress = input.DeliveryAddress
	order.ShipToCode = input.ShipToCode
	order.ContactEmail = input.ContactEmail
	order.ContactPhone = input.ContactPhone
	order.PODate = input.PODate
	order.ReceivedDate = received
	order.RequestedDeliveryDate = input.RequestedDeliveryDate
	order.PaymentTerms = input.PaymentTerms
	order.Incoterms = input.Incoterms
	order.DiscountPercent = input.DiscountPercent
	order.BusinessCategory = input.BusinessCategory
	order.SubtotalMinor = calculation.SubtotalMinor
	order.DiscountMinor = calculation.DiscountMinor
	order.PpnBps = calculation.PpnBps
	order.PpnMinor = calculation.PpnMinor
	order.AdjustmentMinor = calculation.AdjustmentMinor
	order.AdjustmentReason = calculation.AdjustmentReason
	order.GrandTotalMinor = calculation.GrandTotalMinor
	order.LateValidityAcceptedAt = lateState.AcceptedAt
	order.LateValidityAcceptedBy = lateState.AcceptedBy
	order.LateValidityDaysPast = lateState.DaysPast
	order.LateValidityNote = lateState.Note
	order.LateValidityReceivedDate = lateState.ReceivedDate
	order.LateValidityValidUntil = lateState.ValidUntil
	order.Items = make([]PurchaseOrderItem, len(lines))
	for index, line := range lines {
		order.Items[index] = line
		if line.DescriptionLines != nil {
			order.Items[index].DescriptionLines = append([]string(nil), line.DescriptionLines...)
		}
	}
	order.AggregateGroups = make([]PurchaseOrderAggregateGroup, len(input.AggregateGroups))
	for index, group := range input.AggregateGroups {
		order.AggregateGroups[index] = PurchaseOrderAggregateGroup{
			Title:                  strings.TrimSpace(group.Title),
			OrderedQuantityScaled:  group.OrderedQuantityScaled,
			OrderedUoM:             strings.TrimSpace(group.OrderedUoM),
			ShowChildrenToCustomer: group.ShowChildrenToCustomer,
		}
	}
	return order
}

func purchaseOrderApprovalLabel(order PurchaseOrder) string {
	if number := strings.TrimSpace(order.PONumber); number != "" {
		return number
	}
	if quote := strings.TrimSpace(order.QuoteNumber); quote != "" {
		return quote
	}
	return fmt.Sprintf("Purchase order %d", order.ID)
}

func quotationDraftApprovalHash(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID string,
	draftID int64,
	ownerID *int64,
) (string, error) {
	query := fmt.Sprintf(
		`SELECT payload FROM %s.quotation_drafts WHERE id = $1 AND org_id = $2`, schema)
	args := []any{draftID, orgID}
	if ownerID != nil {
		query += ` AND user_id = $3`
		args = append(args, *ownerID)
	}
	var payload json.RawMessage
	err := q.QueryRow(ctx, query, args...).Scan(&payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrApprovalNotFound
	}
	if err != nil {
		return "", fmt.Errorf("load quotation draft %d for approval: %w", draftID, err)
	}
	hash, err := HashCanonicalJSON(payload)
	if err != nil {
		return "", fmt.Errorf("hash quotation draft %d: %w", draftID, err)
	}
	return hash, nil
}

func resolveApprovalTeam(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID string,
	submitterID int64,
	teamID *int64,
) (int64, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT DISTINCT tm.team_id
		FROM %s.team_members tm
		JOIN %s.team_members sup
		  ON sup.org_id = tm.org_id
		 AND sup.team_id = tm.team_id
		 AND sup.team_role = 'supervisor'
		 AND sup.user_id <> tm.user_id
		JOIN %s.users u
		  ON u.id = sup.user_id
		 AND u.org_id = sup.org_id
		 AND u.is_active = TRUE
		 AND u.role IN ('supervisor', 'admin')
		WHERE tm.org_id = $1 AND tm.user_id = $2
		ORDER BY tm.team_id ASC`, schema, schema, schema), orgID, submitterID)
	if err != nil {
		return 0, fmt.Errorf("resolve approval team: %w", err)
	}
	defer rows.Close()
	teamIDs := make([]int64, 0, 4)
	for rows.Next() {
		var candidate int64
		if err := rows.Scan(&candidate); err != nil {
			return 0, fmt.Errorf("scan approval team: %w", err)
		}
		teamIDs = append(teamIDs, candidate)
	}
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("iterate approval teams: %w", err)
	}
	if len(teamIDs) == 0 {
		return 0, ErrApprovalNoSupervisor
	}
	if teamID != nil {
		for _, candidate := range teamIDs {
			if candidate == *teamID {
				return candidate, nil
			}
		}
		return 0, ErrApprovalNoSupervisor
	}
	return teamIDs[0], nil
}

func (s *Store) SubmitApprovalRequest(
	ctx context.Context,
	submitterID int64,
	docType string,
	docID int64,
	teamID *int64,
) (ApprovalRequest, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return ApprovalRequest{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return ApprovalRequest{}, err
	}
	schema := s.configSchema()

	var contentHash, documentLabel string
	switch docType {
	case ApprovalDocQuotationDraft:
		var label, subject, customerName string
		var payload json.RawMessage
		err := pool.QueryRow(ctx, fmt.Sprintf(`
			SELECT label, subject, customer_name, payload
			FROM %s.quotation_drafts
			WHERE id = $1 AND org_id = $2 AND user_id = $3`, schema),
			docID, org.ID, submitterID).Scan(&label, &subject, &customerName, &payload)
		if errors.Is(err, pgx.ErrNoRows) {
			return ApprovalRequest{}, ErrApprovalNotFound
		}
		if err != nil {
			return ApprovalRequest{}, fmt.Errorf("load quotation draft %d: %w", docID, err)
		}
		contentHash, err = HashCanonicalJSON(payload)
		if err != nil {
			return ApprovalRequest{}, fmt.Errorf("hash quotation draft %d: %w", docID, err)
		}
		documentLabel = DraftDisplayName(label, subject, customerName)
	case ApprovalDocPurchaseOrder:
		order, err := getPurchaseOrder(ctx, pool, schema, org.ID, docID)
		if errors.Is(err, ErrPurchaseOrderNotFound) {
			return ApprovalRequest{}, ErrApprovalNotFound
		}
		if err != nil {
			return ApprovalRequest{}, err
		}
		if order.State != PurchaseOrderStateDraft {
			return ApprovalRequest{}, ErrApprovalNotFound
		}
		contentHash = HashPurchaseOrder(order)
		documentLabel = purchaseOrderApprovalLabel(order)
	default:
		return ApprovalRequest{}, ErrApprovalInvalidDocument
	}

	resolvedTeamID, err := resolveApprovalTeam(ctx, pool, schema, org.ID, submitterID, teamID)
	if err != nil {
		return ApprovalRequest{}, err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return ApprovalRequest{}, fmt.Errorf("begin approval request transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.approval_requests
		SET status = 'stale'
		WHERE org_id = $1 AND document_type = $2 AND document_id = $3
		  AND status = 'pending'`, schema), org.ID, docType, docID); err != nil {
		return ApprovalRequest{}, fmt.Errorf("mark prior approval requests stale: %w", err)
	}
	var requestID int64
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.approval_requests (
			org_id, team_id, document_type, document_id, document_label,
			content_hash, submitted_by, status
		) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
		RETURNING id`, schema),
		org.ID, resolvedTeamID, docType, docID, documentLabel,
		contentHash, submitterID).Scan(&requestID); err != nil {
		return ApprovalRequest{}, fmt.Errorf("insert approval request: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return ApprovalRequest{}, fmt.Errorf("commit approval request: %w", err)
	}
	return loadApprovalRequestByID(ctx, pool, schema, org.ID, requestID)
}

func (s *Store) DecideApprovalRequest(
	ctx context.Context,
	requestID, reviewerID int64,
	decision, feedback string,
) (ApprovalRequest, error) {
	if decision != ApprovalStatusApproved && decision != ApprovalStatusRejected {
		return ApprovalRequest{}, ErrApprovalInvalidDecision
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return ApprovalRequest{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return ApprovalRequest{}, err
	}
	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return ApprovalRequest{}, fmt.Errorf("begin approval decision transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var storedID, documentID, submittedBy int64
	var teamID pgtype.Int8
	var documentType, contentHash, status string
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, team_id, document_type, document_id, content_hash,
		       submitted_by, status
		FROM %s.approval_requests
		WHERE id = $1 AND org_id = $2
		FOR UPDATE`, schema), requestID, org.ID).Scan(
		&storedID, &teamID, &documentType, &documentID, &contentHash,
		&submittedBy, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return ApprovalRequest{}, ErrApprovalNotFound
	}
	if err != nil {
		return ApprovalRequest{}, fmt.Errorf("lock approval request %d: %w", requestID, err)
	}
	if status != ApprovalStatusPending {
		return ApprovalRequest{}, ErrApprovalStale
	}
	if submittedBy == reviewerID {
		return ApprovalRequest{}, ErrApprovalForbidden
	}
	if !teamID.Valid {
		return ApprovalRequest{}, ErrApprovalForbidden
	}
	var allowed bool
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT EXISTS (
			SELECT 1
			FROM %s.users u
			JOIN %s.team_members tm
			  ON tm.user_id = u.id AND tm.org_id = u.org_id
			WHERE u.id = $1 AND u.org_id = $2
			  AND u.is_active = TRUE
			  AND u.role IN ('supervisor', 'admin')
			  AND tm.team_id = $3
			  AND tm.team_role = 'supervisor'
		)`, schema, schema), reviewerID, org.ID, teamID.Int64).Scan(&allowed); err != nil {
		return ApprovalRequest{}, fmt.Errorf("check approval reviewer %d: %w", reviewerID, err)
	}
	if !allowed {
		return ApprovalRequest{}, ErrApprovalForbidden
	}

	var liveHash string
	switch documentType {
	case ApprovalDocQuotationDraft:
		hash, err := quotationDraftApprovalHash(ctx, tx, schema, org.ID, documentID, nil)
		if errors.Is(err, ErrApprovalNotFound) {
			liveHash = ""
		} else if err != nil {
			return ApprovalRequest{}, err
		} else {
			liveHash = hash
		}
	case ApprovalDocPurchaseOrder:
		order, err := getPurchaseOrder(ctx, tx, schema, org.ID, documentID)
		if errors.Is(err, ErrPurchaseOrderNotFound) {
			liveHash = ""
		} else if err != nil {
			return ApprovalRequest{}, err
		} else {
			liveHash = HashPurchaseOrder(order)
		}
	default:
		return ApprovalRequest{}, ErrApprovalInvalidDocument
	}
	if liveHash == "" || liveHash != contentHash {
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			UPDATE %s.approval_requests
			SET status = 'stale'
			WHERE id = $1 AND org_id = $2`, schema), storedID, org.ID); err != nil {
			return ApprovalRequest{}, fmt.Errorf("mark approval request %d stale: %w", storedID, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return ApprovalRequest{}, fmt.Errorf("commit stale approval request: %w", err)
		}
		return ApprovalRequest{}, ErrApprovalStale
	}

	trimmedFeedback := strings.TrimSpace(feedback)
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.approval_reviews (
			org_id, request_id, reviewer_id, decision, feedback
		) VALUES ($1, $2, $3, $4, $5)`, schema),
		org.ID, storedID, reviewerID, decision, trimmedFeedback); err != nil {
		return ApprovalRequest{}, fmt.Errorf("insert approval review: %w", err)
	}
	tag, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.approval_requests
		SET status = $3, decided_at = NOW(), decided_by = $4,
		    decision_feedback = $5
		WHERE id = $1 AND org_id = $2 AND status = 'pending'`, schema),
		storedID, org.ID, decision, reviewerID, trimmedFeedback)
	if err != nil {
		return ApprovalRequest{}, fmt.Errorf("update approval request %d: %w", storedID, err)
	}
	if tag.RowsAffected() != 1 {
		return ApprovalRequest{}, ErrApprovalStale
	}
	updated, err := loadApprovalRequestByID(ctx, tx, schema, org.ID, storedID)
	if err != nil {
		return ApprovalRequest{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return ApprovalRequest{}, fmt.Errorf("commit approval decision: %w", err)
	}
	return updated, nil
}

func (s *Store) GetDocumentApprovalStatus(
	ctx context.Context,
	userID int64,
	docType string,
	docID int64,
) (DocumentApprovalStatus, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return DocumentApprovalStatus{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return DocumentApprovalStatus{}, err
	}
	schema := s.configSchema()
	if docType != ApprovalDocQuotationDraft && docType != ApprovalDocPurchaseOrder {
		return DocumentApprovalStatus{}, ErrApprovalInvalidDocument
	}
	var approvalRequired bool
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT approval_required FROM %s.company_profile WHERE org_id = $1`, schema),
		org.ID).Scan(&approvalRequired); err != nil {
		return DocumentApprovalStatus{}, fmt.Errorf("read approval requirement: %w", err)
	}
	var liveHash string
	switch docType {
	case ApprovalDocQuotationDraft:
		liveHash, err = quotationDraftApprovalHash(ctx, pool, schema, org.ID, docID, &userID)
		if err != nil {
			return DocumentApprovalStatus{}, err
		}
	case ApprovalDocPurchaseOrder:
		order, loadErr := getPurchaseOrder(ctx, pool, schema, org.ID, docID)
		if errors.Is(loadErr, ErrPurchaseOrderNotFound) {
			return DocumentApprovalStatus{}, ErrApprovalNotFound
		}
		if loadErr != nil {
			return DocumentApprovalStatus{}, loadErr
		}
		liveHash = HashPurchaseOrder(order)
	}
	requests, err := queryApprovalRequests(ctx, pool, schema, org.ID, `
		WHERE ar.org_id = $1 AND ar.document_type = $2 AND ar.document_id = $3
		ORDER BY ar.submitted_at DESC, ar.id DESC
		LIMIT 1`, org.ID, docType, docID)
	if err != nil {
		return DocumentApprovalStatus{}, err
	}
	result := DocumentApprovalStatus{
		ApprovalRequired:   approvalRequired,
		EffectiveStatus:    "none",
		CurrentContentHash: liveHash,
	}
	if len(requests) == 0 {
		return result, nil
	}
	latest := requests[0]
	result.Latest = &latest
	result.EffectiveStatus = latest.Status
	if (latest.Status == ApprovalStatusPending || latest.Status == ApprovalStatusApproved) &&
		latest.ContentHash != liveHash {
		result.EffectiveStatus = ApprovalStatusStale
	}
	return result, nil
}

func (s *Store) ListApprovalQueue(
	ctx context.Context,
	reviewerID int64,
	includeDecided bool,
) ([]ApprovalRequest, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	clause := fmt.Sprintf(`
		WHERE ar.org_id = $1
		  AND ar.submitted_by <> $2
		  AND ar.team_id IS NOT NULL
		  AND EXISTS (
			SELECT 1
			FROM %s.team_members tm
			JOIN %s.users ru
			  ON ru.id = tm.user_id AND ru.org_id = tm.org_id
			WHERE tm.org_id = ar.org_id
			  AND tm.team_id = ar.team_id
			  AND tm.user_id = $2
			  AND tm.team_role = 'supervisor'
			  AND ru.is_active = TRUE
			  AND ru.role IN ('supervisor', 'admin')
		  )`, schema, schema)
	if !includeDecided {
		clause += ` AND ar.status = 'pending'`
	}
	clause += ` ORDER BY ar.submitted_at DESC, ar.id DESC`
	return queryApprovalRequests(ctx, pool, schema, org.ID, clause, org.ID, reviewerID)
}

func (s *Store) ListMyApprovalRequests(
	ctx context.Context,
	userID int64,
	limit int,
) ([]ApprovalRequest, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	return queryApprovalRequests(ctx, pool, s.configSchema(), org.ID, `
		WHERE ar.org_id = $1 AND ar.submitted_by = $2
		ORDER BY ar.submitted_at DESC, ar.id DESC
		LIMIT $3`, org.ID, userID, limit)
}

func (s *Store) CheckQuotationDraftApproval(
	ctx context.Context,
	userID, draftID int64,
	expectedHash string,
) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	schema := s.configSchema()
	approvalRequired, role, err := loadApprovalSettingAndRole(ctx, pool, schema, org.ID, userID)
	if err != nil {
		return err
	}
	if !approvalRequired || role == "supervisor" || role == "admin" {
		return nil
	}
	var status, contentHash string
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT status, content_hash
		FROM %s.approval_requests
		WHERE org_id = $1 AND document_type = $2 AND document_id = $3
		  AND submitted_by = $4
		ORDER BY submitted_at DESC, id DESC
		LIMIT 1`, schema), org.ID, ApprovalDocQuotationDraft, draftID, userID).
		Scan(&status, &contentHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrApprovalRequired
	}
	if err != nil {
		return fmt.Errorf("load quotation draft approval: %w", err)
	}
	if status == ApprovalStatusApproved && contentHash == expectedHash {
		return nil
	}
	switch status {
	case ApprovalStatusPending:
		return ErrApprovalPending
	case ApprovalStatusRejected:
		return ErrApprovalRejected
	case ApprovalStatusStale, ApprovalStatusApproved:
		return ErrApprovalStale
	default:
		return ErrApprovalRequired
	}
}

func loadApprovalSettingAndRole(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID string,
	userID int64,
) (bool, string, error) {
	var required bool
	var role string
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT cp.approval_required, u.role
		FROM %s.company_profile cp
		JOIN %s.users u ON u.org_id = cp.org_id
		WHERE cp.org_id = $1 AND u.id = $2`, schema, schema), orgID, userID).
		Scan(&required, &role)
	if err != nil {
		return false, "", fmt.Errorf("load approval settings for user %d: %w", userID, err)
	}
	return required, role, nil
}

func checkPurchaseOrderApprovalGate(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID string,
	orderID, actorID int64,
	currentHash string,
) error {
	approvalRequired, role, err := loadApprovalSettingAndRole(ctx, q, schema, orgID, actorID)
	if err != nil {
		return err
	}
	if !approvalRequired || role != "staff" {
		return nil
	}
	var status, contentHash string
	err = q.QueryRow(ctx, fmt.Sprintf(`
		SELECT status, content_hash
		FROM %s.approval_requests
		WHERE org_id = $1 AND document_type = $2 AND document_id = $3
		ORDER BY submitted_at DESC, id DESC
		LIMIT 1
		FOR UPDATE`, schema), orgID, ApprovalDocPurchaseOrder, orderID).
		Scan(&status, &contentHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrApprovalRequired
	}
	if err != nil {
		return fmt.Errorf("load purchase order approval: %w", err)
	}
	if status == ApprovalStatusApproved && contentHash == currentHash {
		return nil
	}
	switch status {
	case ApprovalStatusPending:
		return ErrApprovalPending
	case ApprovalStatusRejected:
		return ErrApprovalRejected
	case ApprovalStatusStale, ApprovalStatusApproved:
		return ErrApprovalStale
	default:
		return ErrApprovalRequired
	}
}

func markStaleApprovalsTx(
	ctx context.Context,
	tx pgx.Tx,
	schema, orgID, docType string,
	docID int64,
	newHash string,
) error {
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.approval_requests
		SET status = 'stale'
		WHERE org_id = $1 AND document_type = $2 AND document_id = $3
		  AND status IN ('pending', 'approved')
		  AND content_hash <> $4`, schema),
		orgID, docType, docID, newHash); err != nil {
		return fmt.Errorf("mark approval requests stale: %w", err)
	}
	return nil
}

const approvalRequestSelect = `
SELECT ar.id, ar.team_id, COALESCE(t.name, ''),
       ar.document_type, ar.document_id, ar.document_label, ar.content_hash,
       ar.submitted_by,
       COALESCE(NULLIF(btrim(COALESCE(su.display_name, '')), ''), COALESCE(su.email, '')),
       COALESCE(su.email, ''),
       ar.submitted_at, ar.status, ar.decided_at, ar.decided_by,
       COALESCE(NULLIF(btrim(COALESCE(du.display_name, '')), ''), COALESCE(du.email, '')),
       ar.decision_feedback
FROM %s.approval_requests ar
LEFT JOIN %s.teams t ON t.id = ar.team_id AND t.org_id = ar.org_id
LEFT JOIN %s.users su ON su.id = ar.submitted_by AND su.org_id = ar.org_id
LEFT JOIN %s.users du ON du.id = ar.decided_by AND du.org_id = ar.org_id`

func scanApprovalRequest(scanner approvalRow) (ApprovalRequest, error) {
	var request ApprovalRequest
	var teamID, decidedBy pgtype.Int8
	var decidedAt pgtype.Timestamptz
	err := scanner.Scan(
		&request.ID, &teamID, &request.TeamName,
		&request.DocumentType, &request.DocumentID, &request.DocumentLabel,
		&request.ContentHash, &request.SubmittedBy, &request.SubmitterName,
		&request.SubmitterEmail, &request.SubmittedAt, &request.Status,
		&decidedAt, &decidedBy, &request.DeciderName, &request.DecisionFeedback)
	if err != nil {
		return ApprovalRequest{}, err
	}
	if teamID.Valid {
		value := teamID.Int64
		request.TeamID = &value
	}
	if decidedAt.Valid {
		value := decidedAt.Time
		request.DecidedAt = &value
	}
	if decidedBy.Valid {
		value := decidedBy.Int64
		request.DecidedBy = &value
	}
	request.Reviews = make([]ApprovalReview, 0)
	return request, nil
}

func queryApprovalRequests(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID, clause string,
	args ...any,
) ([]ApprovalRequest, error) {
	query := fmt.Sprintf(approvalRequestSelect, schema, schema, schema, schema) + " " + clause
	rows, err := q.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("query approval requests: %w", err)
	}
	defer rows.Close()
	requests := make([]ApprovalRequest, 0)
	for rows.Next() {
		request, err := scanApprovalRequest(rows)
		if err != nil {
			return nil, fmt.Errorf("scan approval request: %w", err)
		}
		requests = append(requests, request)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate approval requests: %w", err)
	}
	if err := attachApprovalReviews(ctx, q, schema, orgID, requests); err != nil {
		return nil, err
	}
	return requests, nil
}

func attachApprovalReviews(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID string,
	requests []ApprovalRequest,
) error {
	byID := make(map[int64]int, len(requests))
	ids := make([]int64, 0, len(requests))
	for index := range requests {
		requests[index].Reviews = make([]ApprovalReview, 0)
		byID[requests[index].ID] = index
		ids = append(ids, requests[index].ID)
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT r.id, r.request_id, r.reviewer_id,
		       COALESCE(NULLIF(btrim(COALESCE(u.display_name, '')), ''), COALESCE(u.email, '')),
		       COALESCE(u.email, ''), r.decision, r.feedback, r.reviewed_at
		FROM %s.approval_reviews r
		JOIN %s.users u ON u.id = r.reviewer_id AND u.org_id = r.org_id
		WHERE r.org_id = $1 AND r.request_id = ANY($2)
		ORDER BY r.reviewed_at ASC, r.id ASC`, schema, schema), orgID, ids)
	if err != nil {
		return fmt.Errorf("load approval reviews: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var review ApprovalReview
		if err := rows.Scan(
			&review.ID, &review.RequestID, &review.ReviewerID,
			&review.ReviewerName, &review.ReviewerEmail,
			&review.Decision, &review.Feedback, &review.ReviewedAt); err != nil {
			return fmt.Errorf("scan approval review: %w", err)
		}
		index, ok := byID[review.RequestID]
		if !ok {
			continue
		}
		requests[index].Reviews = append(requests[index].Reviews, review)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate approval reviews: %w", err)
	}
	return nil
}

func loadApprovalRequestByID(
	ctx context.Context,
	q approvalQuerier,
	schema, orgID string,
	requestID int64,
) (ApprovalRequest, error) {
	requests, err := queryApprovalRequests(ctx, q, schema, orgID,
		`WHERE ar.org_id = $1 AND ar.id = $2`, orgID, requestID)
	if err != nil {
		return ApprovalRequest{}, err
	}
	if len(requests) == 0 {
		return ApprovalRequest{}, ErrApprovalNotFound
	}
	return requests[0], nil
}
