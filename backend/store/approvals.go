package store

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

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
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		if err != nil {
			return "", fmt.Errorf("decode canonical json: %w", err)
		}
		return "", fmt.Errorf("decode canonical json: trailing data")
	}
	encoder := canonicalEncoder{buf: make([]byte, 0, len(raw)+len(raw)/4+32)}
	if err := encoder.writeValue(value, 0); err != nil {
		return "", err
	}
	sum := sha256.Sum256(encoder.buf)
	return hex.EncodeToString(sum[:]), nil
}

type canonicalEncoder struct {
	buf      []byte
	keyStack [][]string
}

func appendJSONString(dst []byte, src string) []byte {
	dst = append(dst, '"')
	start := 0
	for i := 0; i < len(src); {
		if b := src[i]; b < utf8.RuneSelf {
			if b >= 0x20 && b != '"' && b != '\\' && b != '<' && b != '>' && b != '&' {
				i++
				continue
			}
			dst = append(dst, src[start:i]...)
			switch b {
			case '\\', '"':
				dst = append(dst, '\\', b)
			case '\b':
				dst = append(dst, '\\', 'b')
			case '\f':
				dst = append(dst, '\\', 'f')
			case '\n':
				dst = append(dst, '\\', 'n')
			case '\r':
				dst = append(dst, '\\', 'r')
			case '\t':
				dst = append(dst, '\\', 't')
			default:
				const hexDigits = "0123456789abcdef"
				dst = append(dst, '\\', 'u', '0', '0', hexDigits[b>>4], hexDigits[b&0xF])
			}
			i++
			start = i
			continue
		}
		c, size := utf8.DecodeRuneInString(src[i:])
		if c == utf8.RuneError && size == 1 {
			dst = append(dst, src[start:i]...)
			dst = append(dst, `\ufffd`...)
			i += size
			start = i
			continue
		}
		if c == '\u2028' || c == '\u2029' {
			const hexDigits = "0123456789abcdef"
			dst = append(dst, src[start:i]...)
			dst = append(dst, '\\', 'u', '2', '0', '2', hexDigits[c&0xF])
			i += size
			start = i
			continue
		}
		i += size
	}
	dst = append(dst, src[start:]...)
	dst = append(dst, '"')
	return dst
}

func appendJSONBool(dst []byte, value bool) []byte {
	if value {
		return append(dst, "true"...)
	}
	return append(dst, "false"...)
}

func appendJSONInt(dst []byte, value int64) []byte {
	return strconv.AppendInt(dst, value, 10)
}

func appendJSONDate(dst []byte, value time.Time) []byte {
	dst = append(dst, '"')
	dst = normalizeDate(&value).AppendFormat(dst, "2006-01-02")
	return append(dst, '"')
}

func appendJSONNullableDate(dst []byte, value *time.Time) []byte {
	if value == nil {
		return append(dst, "null"...)
	}
	dst = append(dst, '"')
	dst = normalizeDate(value).AppendFormat(dst, "2006-01-02")
	return append(dst, '"')
}

func appendJSONNullableInt(dst []byte, value *int) []byte {
	if value == nil {
		return append(dst, "null"...)
	}
	return strconv.AppendInt(dst, int64(*value), 10)
}

func appendJSONOptionalInt(dst []byte, value *int) []byte {
	if value == nil {
		return append(dst, "null"...)
	}
	return strconv.AppendInt(dst, int64(*value), 10)
}

func (e *canonicalEncoder) writeValue(value any, depth int) error {
	switch typed := value.(type) {
	case nil:
		e.buf = append(e.buf, "null"...)
	case bool:
		e.buf = appendJSONBool(e.buf, typed)
	case string:
		e.buf = appendJSONString(e.buf, typed)
	case json.Number:
		e.buf = append(e.buf, typed...)
	case []any:
		e.buf = append(e.buf, '[')
		for index, element := range typed {
			if index > 0 {
				e.buf = append(e.buf, ',')
			}
			if err := e.writeValue(element, depth); err != nil {
				return err
			}
		}
		e.buf = append(e.buf, ']')
	case map[string]any:
		for depth >= len(e.keyStack) {
			e.keyStack = append(e.keyStack, make([]string, 0, len(typed)))
		}
		keys := e.keyStack[depth][:0]
		for key := range typed {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		e.keyStack[depth] = keys
		e.buf = append(e.buf, '{')
		for index, key := range keys {
			if index > 0 {
				e.buf = append(e.buf, ',')
			}
			e.buf = appendJSONString(e.buf, key)
			e.buf = append(e.buf, ':')
			if err := e.writeValue(typed[key], depth+1); err != nil {
				return err
			}
		}
		e.buf = append(e.buf, '}')
	default:
		encoded, err := json.Marshal(typed)
		if err != nil {
			return err
		}
		e.buf = append(e.buf, encoded...)
	}
	return nil
}

func (e *canonicalEncoder) writeKeyPrefix(key string) {
	e.buf = append(e.buf, '"')
	e.buf = append(e.buf, key...)
	e.buf = append(e.buf, '"', ':')
}

func (e *canonicalEncoder) writeStringEntry(key, value string) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONString(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) writeIntEntry(key string, value int64) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONInt(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) writeBoolEntry(key string, value bool) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONBool(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) writeDateEntry(key string, value time.Time) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONDate(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) writeNullableDateEntry(key string, value *time.Time) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONNullableDate(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) writeNullableIntEntry(key string, value *int) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONNullableInt(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) writeOptionalIntEntry(key string, value *int) {
	e.writeKeyPrefix(key)
	e.buf = appendJSONOptionalInt(e.buf, value)
	e.buf = append(e.buf, ',')
}

func (e *canonicalEncoder) finishObject() {
	e.buf[len(e.buf)-1] = '}'
}

func HashPurchaseOrder(order PurchaseOrder) string {
	sum := sha256.Sum256(purchaseOrderCanonicalBytes(order))
	return hex.EncodeToString(sum[:])
}

func purchaseOrderCanonicalBytes(order PurchaseOrder) []byte {
	var groupIndexByID map[int64]int
	for index, group := range order.AggregateGroups {
		if group.ID != 0 {
			if groupIndexByID == nil {
				groupIndexByID = make(map[int64]int, len(order.AggregateGroups))
			}
			groupIndexByID[group.ID] = index + 1
		}
	}
	businessCategory := strings.TrimSpace(order.BusinessCategory)
	if businessCategory == "" {
		businessCategory = PurchaseOrderBusinessCategoryOthers
	}
	capacity := 1024 + len(order.AggregateGroups)*160
	for _, item := range order.Items {
		capacity += 384 + len(item.Description) + len(item.UoM) + len(item.GroupKey) +
			len(item.ParentDescription) + len(item.DescriptionLines)*24
	}
	e := canonicalEncoder{buf: make([]byte, 0, capacity)}
	e.buf = append(e.buf, '{')
	e.writeIntEntry("adjustment_minor", order.AdjustmentMinor)
	e.writeStringEntry("adjustment_reason", order.AdjustmentReason)
	e.writeStringEntry("billing_address", order.BillingAddress)
	e.writeStringEntry("business_category", businessCategory)
	e.writeStringEntry("contact_email", order.ContactEmail)
	e.writeStringEntry("contact_phone", order.ContactPhone)
	e.writeStringEntry("currency", order.Currency)
	e.writeIntEntry("customer_id", order.CustomerID)
	e.writeStringEntry("customer_name", order.CustomerName)
	e.writeStringEntry("delivery_address", order.DeliveryAddress)
	e.writeIntEntry("discount_minor", order.DiscountMinor)
	e.writeIntEntry("discount_percent", int64(order.DiscountPercent))
	e.writeIntEntry("grand_total_minor", order.GrandTotalMinor)
	e.writeKeyPrefix("groups")
	e.buf = append(e.buf, '[')
	for index, group := range order.AggregateGroups {
		if index > 0 {
			e.buf = append(e.buf, ',')
		}
		e.buf = append(e.buf, '{')
		e.writeIntEntry("ordered_quantity_scaled", group.OrderedQuantityScaled)
		e.writeStringEntry("ordered_uom", group.OrderedUoM)
		e.writeBoolEntry("show_children_to_customer", group.ShowChildrenToCustomer)
		e.writeStringEntry("title", group.Title)
		e.finishObject()
	}
	e.buf = append(e.buf, ']', ',')
	e.writeStringEntry("incoterms", strings.TrimSpace(order.Incoterms))
	e.writeKeyPrefix("items")
	e.buf = append(e.buf, '[')
	for index, item := range order.Items {
		if index > 0 {
			e.buf = append(e.buf, ',')
		}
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
		e.buf = append(e.buf, '{')
		e.writeIntEntry("aggregate_group_index", int64(groupIndex))
		e.writeStringEntry("description", item.Description)
		e.writeKeyPrefix("description_lines")
		e.buf = append(e.buf, '[')
		for lineIndex, line := range item.DescriptionLines {
			if lineIndex > 0 {
				e.buf = append(e.buf, ',')
			}
			e.buf = appendJSONString(e.buf, line)
		}
		e.buf = append(e.buf, ']', ',')
		e.writeBoolEntry("discount_enabled", item.DiscountEnabled)
		e.writeIntEntry("discount_minor", item.DiscountMinor)
		e.writeIntEntry("discount_percent", int64(item.DiscountPercent))
		e.writeIntEntry("gross_minor", item.GrossMinor)
		e.writeStringEntry("group_key", item.GroupKey)
		e.writeStringEntry("line_kind", lineKind)
		e.writeIntEntry("line_number", int64(lineNumber))
		e.writeIntEntry("net_minor", item.NetMinor)
		e.writeStringEntry("parent_description", item.ParentDescription)
		e.writeIntEntry("quantity_scaled", item.QuantityScaled)
		e.writeOptionalIntEntry("quotation_item_no", item.QuotationItemNo)
		e.writeOptionalIntEntry("quotation_sub_no", item.QuotationSubNo)
		e.writeIntEntry("unit_price_minor", item.UnitPriceMinor)
		e.writeStringEntry("uom", item.UoM)
		e.finishObject()
	}
	e.buf = append(e.buf, ']', ',')
	e.writeBoolEntry("late_validity_accepted", order.LateValidityAcceptedAt != nil)
	e.writeNullableIntEntry("late_validity_days_past", order.LateValidityDaysPast)
	e.writeStringEntry("late_validity_note", order.LateValidityNote)
	e.writeNullableDateEntry("late_validity_received_date", order.LateValidityReceivedDate)
	e.writeNullableDateEntry("late_validity_valid_until", order.LateValidityValidUntil)
	e.writeStringEntry("payment_terms", order.PaymentTerms)
	e.writeNullableDateEntry("po_date", order.PODate)
	e.writeStringEntry("po_number", order.PONumber)
	e.writeIntEntry("ppn_bps", int64(order.PpnBps))
	e.writeIntEntry("ppn_minor", order.PpnMinor)
	e.writeIntEntry("printed_discount_minor", order.PrintedDiscountMinor)
	e.writeIntEntry("printed_grand_total_minor", order.PrintedGrandTotalMinor)
	e.writeIntEntry("printed_ppn_minor", order.PrintedPpnMinor)
	e.writeIntEntry("printed_subtotal_minor", order.PrintedSubtotalMinor)
	e.writeIntEntry("quotation_id", order.QuotationID)
	e.writeStringEntry("quote_number", order.QuoteNumber)
	e.writeKeyPrefix("received_date")
	if order.ReceivedDate.IsZero() {
		e.buf = append(e.buf, "null"...)
	} else {
		e.buf = appendJSONDate(e.buf, order.ReceivedDate)
	}
	e.buf = append(e.buf, ',')
	e.writeNullableDateEntry("requested_delivery_date", order.RequestedDeliveryDate)
	e.writeStringEntry("service_category", order.ServiceCategory)
	e.writeStringEntry("ship_to_code", order.ShipToCode)
	e.writeIntEntry("source_revision", int64(order.SourceRevision))
	e.writeIntEntry("subtotal_minor", order.SubtotalMinor)
	e.writeStringEntry("tax_category", order.TaxCategory)
	e.writeStringEntry("tax_type", order.TaxType)
	e.writeStringEntry("tax_zone", order.TaxZone)
	e.finishObject()
	return e.buf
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
		`SELECT payload::text FROM %s.quotation_drafts WHERE id = $1 AND org_id = $2`, schema)
	args := []any{draftID, orgID}
	if ownerID != nil {
		query += ` AND user_id = $3`
		args = append(args, *ownerID)
	}
	var payload []byte
	err := q.QueryRow(ctx, query, args...).Scan(&payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrApprovalNotFound
	}
	if err != nil {
		return "", fmt.Errorf("load quotation draft %d for approval: %w", draftID, err)
	}
	hash, err := HashCanonicalJSON(json.RawMessage(payload))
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

	tx, err := pool.Begin(ctx)
	if err != nil {
		return ApprovalRequest{}, fmt.Errorf("begin approval request transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var contentHash, documentLabel string
	switch docType {
	case ApprovalDocQuotationDraft:
		var label, subject, customerName string
		var payload []byte
		err := tx.QueryRow(ctx, fmt.Sprintf(`
			SELECT label, subject, customer_name, payload::text
			FROM %s.quotation_drafts
			WHERE id = $1 AND org_id = $2 AND user_id = $3
			FOR UPDATE`, schema),
			docID, org.ID, submitterID).Scan(&label, &subject, &customerName, &payload)
		if errors.Is(err, pgx.ErrNoRows) {
			return ApprovalRequest{}, ErrApprovalNotFound
		}
		if err != nil {
			return ApprovalRequest{}, fmt.Errorf("load quotation draft %d: %w", docID, err)
		}
		contentHash, err = HashCanonicalJSON(json.RawMessage(payload))
		if err != nil {
			return ApprovalRequest{}, fmt.Errorf("hash quotation draft %d: %w", docID, err)
		}
		documentLabel = DraftDisplayName(label, subject, customerName)
	case ApprovalDocPurchaseOrder:
		var lockedID int64
		err := tx.QueryRow(ctx, fmt.Sprintf(`
			SELECT id FROM %s.purchase_orders
			WHERE id = $1 AND org_id = $2 AND state = 'draft'
			FOR UPDATE`, schema), docID, org.ID).Scan(&lockedID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ApprovalRequest{}, ErrApprovalNotFound
		}
		if err != nil {
			return ApprovalRequest{}, fmt.Errorf("lock purchase order %d: %w", docID, err)
		}
		order, err := getPurchaseOrderForApproval(ctx, tx, schema, org.ID, docID)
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

	resolvedTeamID, err := resolveApprovalTeam(ctx, tx, schema, org.ID, submitterID, teamID)
	if err != nil {
		return ApprovalRequest{}, err
	}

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
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return ApprovalRequest{}, fmt.Errorf("acquire approval request connection: %w", err)
	}
	defer conn.Release()
	return loadApprovalRequestByID(ctx, conn, schema, org.ID, requestID)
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
	forceStale := false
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
		order, err := getPurchaseOrderForApproval(ctx, tx, schema, org.ID, documentID)
		if errors.Is(err, ErrPurchaseOrderNotFound) {
			liveHash = ""
		} else if err != nil {
			return ApprovalRequest{}, err
		} else if order.State != PurchaseOrderStateDraft {
			forceStale = true
		} else {
			liveHash = HashPurchaseOrder(order)
		}
	default:
		return ApprovalRequest{}, ErrApprovalInvalidDocument
	}
	if forceStale || liveHash == "" || liveHash != contentHash {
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
	orgID, err := OrgIDFromContext(ctx)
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
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return DocumentApprovalStatus{}, fmt.Errorf("acquire approval status connection: %w", err)
	}
	defer conn.Release()
	var org Organization
	var approvalRequired bool
	var liveHash string
	switch docType {
	case ApprovalDocQuotationDraft:
		var suspended, profileFound, draftFound bool
		var payload []byte
		if err := conn.QueryRow(ctx, fmt.Sprintf(`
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
			orgID, docID, userID).Scan(&org.ID, &org.Name, &suspended, &profileFound, &approvalRequired, &draftFound, &payload); err != nil {
			return DocumentApprovalStatus{}, fmt.Errorf("unknown organization: %w", err)
		}
		if suspended {
			return DocumentApprovalStatus{}, ErrOrganizationSuspended
		}
		if !profileFound {
			return DocumentApprovalStatus{}, fmt.Errorf("read approval requirement: %w", pgx.ErrNoRows)
		}
		if !draftFound {
			return DocumentApprovalStatus{}, ErrApprovalNotFound
		}
		liveHash, err = HashCanonicalJSON(json.RawMessage(payload))
		if err != nil {
			return DocumentApprovalStatus{}, fmt.Errorf("hash quotation draft %d: %w", docID, err)
		}
	case ApprovalDocPurchaseOrder:
		var suspended, profileFound bool
		if err := conn.QueryRow(ctx, fmt.Sprintf(`
			SELECT o.id, o.name, o.suspended_at IS NOT NULL,
			       cp.org_id IS NOT NULL,
			       COALESCE(cp.approval_required, FALSE)
			FROM %s.organizations o
			LEFT JOIN %s.company_profile cp ON cp.org_id = o.id
			WHERE o.id = $1`, schema, schema),
			orgID).Scan(&org.ID, &org.Name, &suspended, &profileFound, &approvalRequired); err != nil {
			return DocumentApprovalStatus{}, fmt.Errorf("unknown organization: %w", err)
		}
		if suspended {
			return DocumentApprovalStatus{}, ErrOrganizationSuspended
		}
		if !profileFound {
			return DocumentApprovalStatus{}, fmt.Errorf("read approval requirement: %w", pgx.ErrNoRows)
		}
		order, loadErr := getPurchaseOrderForApproval(ctx, conn, schema, org.ID, docID)
		if errors.Is(loadErr, ErrPurchaseOrderNotFound) {
			return DocumentApprovalStatus{}, ErrApprovalNotFound
		}
		if loadErr != nil {
			return DocumentApprovalStatus{}, loadErr
		}
		liveHash = HashPurchaseOrder(order)
	}
	requests, err := queryApprovalRequests(ctx, conn, schema, org.ID, `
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
	if _, err := OrgIDFromContext(ctx); err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire approval queue connection: %w", err)
	}
	defer conn.Release()
	org, err := s.requireOrgOn(ctx, conn)
	if err != nil {
		return nil, err
	}
	clause := fmt.Sprintf(`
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
	if !includeDecided {
		clause += ` AND ar.status = 'pending'`
	}
	clause += ` ORDER BY ar.submitted_at DESC, ar.id DESC`
	if !includeDecided {
		return queryApprovalRequestRows(ctx, conn, schema, clause, org.ID, reviewerID)
	}
	return queryApprovalRequests(ctx, conn, schema, org.ID, clause, org.ID, reviewerID)
}

func (s *Store) ListMyApprovalRequests(
	ctx context.Context,
	userID int64,
	limit int,
) ([]ApprovalRequest, error) {
	if _, err := OrgIDFromContext(ctx); err != nil {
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
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire approval requests connection: %w", err)
	}
	defer conn.Release()
	org, err := s.requireOrgOn(ctx, conn)
	if err != nil {
		return nil, err
	}
	return queryApprovalRequests(ctx, conn, s.configSchema(), org.ID, `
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
	requests, err := queryApprovalRequestRows(ctx, q, schema, clause, args...)
	if err != nil {
		return nil, err
	}
	if err := attachApprovalReviews(ctx, q, schema, orgID, requests); err != nil {
		return nil, err
	}
	return requests, nil
}

func queryApprovalRequestRows(
	ctx context.Context,
	q approvalQuerier,
	schema, clause string,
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
