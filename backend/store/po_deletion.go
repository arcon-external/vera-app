package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	DeletionTargetQuotation     = "quotation"
	DeletionTargetPurchaseOrder = "purchase_order"

	DeletionScopeRecord = "record"
	DeletionScopeChain  = "chain"

	DeletionChallengeLength = 10

	DeletionReasonMaxLength = 500

	deletionChallengeTTL = 15 * time.Minute

	DeletionDocumentNumberQuotation = "Quotation number"
	DeletionDocumentNumberPONumber  = "Customer PO number"
	DeletionDocumentNumberSource    = "Source quotation number"
)

const deletionChallengeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ"

var (
	ErrDeletionForbidden           = errors.New("permanently deleting a record requires an administrator")
	ErrDeletionInvalid             = errors.New("deletion request is invalid")
	ErrDeletionTargetNotFound      = errors.New("deletion target not found")
	ErrDeletionScopeUnavailable    = errors.New("that deletion scope is not available for this record")
	ErrDeletionReasonRequired      = errors.New("a permanent deletion needs a reason")
	ErrDeletionTypedNumberMismatch = errors.New("the typed document number does not match the selected record")
	ErrDeletionChallengeRequired   = errors.New("whole-chain deletion needs the ten-letter challenge")
	ErrDeletionChallengeInvalid    = errors.New("the deletion challenge is invalid")
	ErrDeletionChallengeExpired    = errors.New("the deletion challenge has expired")
	ErrDeletionCrossOrgLinked      = errors.New("this quotation is still followed by a purchase order in another organization, so it cannot be deleted here")
)

type DeletionChange struct {
	Field  string
	Label  string
	Before string
	After  string
}

type DeletionChainChangedError struct {
	Changes []DeletionChange
}

func (e *DeletionChainChangedError) Error() string {
	if len(e.Changes) == 0 {
		return "the document chain changed since it was confirmed"
	}
	parts := make([]string, 0, len(e.Changes))
	for _, change := range e.Changes {
		parts = append(parts, fmt.Sprintf("%s: %q -> %q", change.Label, change.Before, change.After))
	}
	return "the document chain changed since it was confirmed: " + strings.Join(parts, "; ")
}

type DeletionRecord struct {
	Type             string
	ID               int64
	UUID             string
	DocumentNumber   string
	SourceReference  string
	Label            string
	State            string
	Version          int64
	Revisions        []int16
	DocumentVersions int
	HistoryEntries   int
}

type DeletionScopePlan struct {
	Scope             string
	Available         bool
	UnavailableReason string
	RequiresChallenge bool
	Removes           []DeletionRecord
	Preserves         []DeletionRecord
}

type DeletionPreview struct {
	TargetType          string
	TargetID            int64
	TargetUUID          string
	DocumentNumber      string
	DocumentNumberLabel string
	QuoteNumber         string
	PONumber            string
	CustomerName        string
	State               string
	SourceMissing       bool
	Version             int64
	Fingerprint         string
	Scopes              []DeletionScopePlan
}

func (p DeletionPreview) ScopePlan(scope string) (DeletionScopePlan, bool) {
	for _, plan := range p.Scopes {
		if plan.Scope == scope {
			return plan, true
		}
	}
	return DeletionScopePlan{}, false
}

type DeletionPreviewInput struct {
	TargetType string
	TargetID   int64
	ActorID    int64
}

type DeletionChallenge struct {
	ID              string
	Letters         string
	Fingerprint     string
	TargetType      string
	TargetID        int64
	Scope           string
	ExpiresAt       time.Time
	ChallengeTarget string
}

type DeletionChallengeInput struct {
	TargetType          string
	TargetID            int64
	Scope               string
	ExpectedFingerprint string
	ActorID             int64
}

type DeletionConfirmInput struct {
	TargetType          string
	TargetID            int64
	Scope               string
	Reason              string
	TypedNumber         string
	ExpectedFingerprint string
	ChallengeID         string
	ChallengeLetters    string
	ActorID             int64
}

type DeletionResult struct {
	Removed  []DeletionRecord
	AuditIDs []int64
}

type DeletionAudit struct {
	UUID            string
	TargetType      string
	DocumentNumber  string
	SourceReference string
	Scope           string
	Reason          string
	CreatedAt       time.Time
	ID              int64
	TargetID        int64
	Actor           int64
}

type deletionQuotationFacts struct {
	ID               int64
	UUID             string
	QuoteNumber      string
	CustomerName     string
	Revisions        []int16
	DocumentVersions int
	ForeignLinkedPOs int
}

type deletionPOFacts struct {
	ID               int64
	UUID             string
	State            string
	PONumber         string
	CustomerName     string
	QuoteNumber      string
	Version          int64
	DocumentVersions int
	HistoryEntries   int
	ItemLines        int
	QuotationID      int64
	FormerQuote      string
	SourceRevision   int16
	SourceMissing    bool
}

type deletionFacts struct {
	Quotation *deletionQuotationFacts
	PO        *deletionPOFacts
	ChainPOs  []deletionPOFacts
}

func (s *Store) PreviewDeletion(ctx context.Context, input DeletionPreviewInput) (DeletionPreview, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return DeletionPreview{}, err
	}
	if err := validateDeletionTarget(input.TargetType, input.TargetID); err != nil {
		return DeletionPreview{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return DeletionPreview{}, err
	}
	schema := s.configSchema()
	if err := requireDeletionAdmin(ctx, pool, schema, org.ID, input.ActorID); err != nil {
		return DeletionPreview{}, err
	}
	if err := purgeExpiredDeletionChallenges(ctx, pool, schema, org.ID, ""); err != nil {
		return DeletionPreview{}, err
	}
	facts, err := loadDeletionFacts(ctx, pool, schema, org.ID, input.TargetType, input.TargetID)
	if err != nil {
		return DeletionPreview{}, err
	}
	return buildDeletionPreview(input.TargetType, facts), nil
}

func (s *Store) CreateDeletionChallenge(ctx context.Context, input DeletionChallengeInput) (DeletionChallenge, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return DeletionChallenge{}, err
	}
	if err := validateDeletionTarget(input.TargetType, input.TargetID); err != nil {
		return DeletionChallenge{}, err
	}
	if input.Scope != DeletionScopeChain {
		return DeletionChallenge{}, fmt.Errorf("%w: only whole-chain deletion asks for the challenge", ErrDeletionInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return DeletionChallenge{}, err
	}
	schema := s.configSchema()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return DeletionChallenge{}, fmt.Errorf("begin deletion challenge: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := requireDeletionAdmin(ctx, tx, schema, org.ID, input.ActorID); err != nil {
		return DeletionChallenge{}, err
	}
	if err := lockDeletionChain(ctx, tx, schema, org.ID, input.TargetType, input.TargetID); err != nil {
		return DeletionChallenge{}, err
	}
	facts, err := loadDeletionFacts(ctx, tx, schema, org.ID, input.TargetType, input.TargetID)
	if err != nil {
		return DeletionChallenge{}, err
	}
	preview := buildDeletionPreview(input.TargetType, facts)
	plan, ok := preview.ScopePlan(DeletionScopeChain)
	if !ok || !plan.Available {
		return DeletionChallenge{}, ErrDeletionScopeUnavailable
	}
	if input.ExpectedFingerprint != preview.Fingerprint {
		return DeletionChallenge{}, &DeletionChainChangedError{
			Changes: deletionFingerprintChanges(input.ExpectedFingerprint, preview.Fingerprint),
		}
	}

	if err := purgeExpiredDeletionChallenges(ctx, tx, schema, org.ID, ""); err != nil {
		return DeletionChallenge{}, err
	}
	letters, err := newDeletionLetters()
	if err != nil {
		return DeletionChallenge{}, err
	}
	var id string
	var expiresAt time.Time
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.deletion_challenges (
			org_id, target_type, target_id, scope, fingerprint,
			letters_sha256, created_by, expires_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
		RETURNING id::text, expires_at`, schema),
		org.ID, input.TargetType, input.TargetID, DeletionScopeChain,
		preview.Fingerprint, deletionLettersHash(letters), input.ActorID,
		time.Now().Add(deletionChallengeTTL),
	).Scan(&id, &expiresAt); err != nil {
		return DeletionChallenge{}, fmt.Errorf("store deletion challenge: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return DeletionChallenge{}, fmt.Errorf("commit deletion challenge: %w", err)
	}
	return DeletionChallenge{
		ID:          id,
		Letters:     letters,
		Fingerprint: preview.Fingerprint,
		TargetType:  input.TargetType,
		TargetID:    input.TargetID,
		Scope:       DeletionScopeChain,
		ExpiresAt:   expiresAt,
	}, nil
}

func (s *Store) ConfirmDeletion(ctx context.Context, input DeletionConfirmInput) (DeletionResult, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return DeletionResult{}, err
	}
	if err := validateDeletionTarget(input.TargetType, input.TargetID); err != nil {
		return DeletionResult{}, err
	}
	if input.Scope != DeletionScopeRecord && input.Scope != DeletionScopeChain {
		return DeletionResult{}, fmt.Errorf("%w: unknown scope %q", ErrDeletionInvalid, input.Scope)
	}
	input.Reason = strings.TrimSpace(input.Reason)
	input.TypedNumber = strings.TrimSpace(input.TypedNumber)
	if input.Reason == "" {
		return DeletionResult{}, ErrDeletionReasonRequired
	}
	if utf8.RuneCountInString(input.Reason) > DeletionReasonMaxLength {
		return DeletionResult{}, fmt.Errorf(
			"%w: the reason must be at most %d characters", ErrDeletionInvalid, DeletionReasonMaxLength)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return DeletionResult{}, err
	}
	schema := s.configSchema()

	if err := requireDeletionAdmin(ctx, pool, schema, org.ID, input.ActorID); err != nil {
		return DeletionResult{}, err
	}
	submittedChallenge := ""
	if input.Scope == DeletionScopeChain && isUUIDText(input.ChallengeID) {
		submittedChallenge = input.ChallengeID
	}
	if err := purgeExpiredDeletionChallenges(ctx, pool, schema, org.ID, submittedChallenge); err != nil {
		return DeletionResult{}, err
	}
	if submittedChallenge != "" {
		expired, err := dropExpiredDeletionChallenge(ctx, pool, schema, org.ID, submittedChallenge)
		if err != nil {
			return DeletionResult{}, err
		}
		if expired {
			return DeletionResult{}, ErrDeletionChallengeExpired
		}
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return DeletionResult{}, fmt.Errorf("begin permanent deletion: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := requireDeletionAdmin(ctx, tx, schema, org.ID, input.ActorID); err != nil {
		return DeletionResult{}, err
	}
	if err := lockDeletionChain(ctx, tx, schema, org.ID, input.TargetType, input.TargetID); err != nil {
		return DeletionResult{}, err
	}

	facts, err := loadDeletionFacts(ctx, tx, schema, org.ID, input.TargetType, input.TargetID)
	if err != nil {
		return DeletionResult{}, err
	}
	preview := buildDeletionPreview(input.TargetType, facts)
	plan, ok := preview.ScopePlan(input.Scope)
	if !ok || !plan.Available {
		return DeletionResult{}, ErrDeletionScopeUnavailable
	}
	if !strings.EqualFold(input.TypedNumber, preview.DocumentNumber) {
		return DeletionResult{}, ErrDeletionTypedNumberMismatch
	}
	if input.ExpectedFingerprint != preview.Fingerprint {
		return DeletionResult{}, &DeletionChainChangedError{
			Changes: deletionFingerprintChanges(input.ExpectedFingerprint, preview.Fingerprint),
		}
	}

	challengeID, err := checkDeletionChallenge(ctx, tx, schema, org.ID, input, preview)
	if err != nil {
		if errors.Is(err, ErrDeletionChallengeExpired) {
			if rollbackErr := tx.Rollback(ctx); rollbackErr != nil && !errors.Is(rollbackErr, pgx.ErrTxClosed) {
				return DeletionResult{}, fmt.Errorf("roll back the expired deletion: %w", rollbackErr)
			}
			if _, cleanupErr := dropExpiredDeletionChallenge(ctx, pool, schema, org.ID, input.ChallengeID); cleanupErr != nil {
				return DeletionResult{}, cleanupErr
			}
		}
		return DeletionResult{}, err
	}

	removed, err := removeDeletionTargets(ctx, tx, schema, org.ID, input, facts, plan)
	if err != nil {
		return DeletionResult{}, err
	}
	auditIDs, err := insertDeletionAudits(ctx, tx, schema, org.ID, input, plan.Removes)
	if err != nil {
		return DeletionResult{}, err
	}
	if challengeID != "" {
		tag, err := tx.Exec(ctx, fmt.Sprintf(`
			DELETE FROM %s.deletion_challenges WHERE id = $1 AND org_id = $2`, schema),
			challengeID, org.ID)
		if err != nil {
			return DeletionResult{}, fmt.Errorf("consume deletion challenge: %w", err)
		}
		if tag.RowsAffected() != 1 {
			return DeletionResult{}, ErrDeletionChallengeInvalid
		}
	}
	if err := purgeDeletionChainChallenges(ctx, tx, schema, org.ID, facts); err != nil {
		return DeletionResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return DeletionResult{}, fmt.Errorf("commit permanent deletion: %w", err)
	}
	return DeletionResult{Removed: removed, AuditIDs: auditIDs}, nil
}

func (s *Store) ListDeletionAudits(ctx context.Context, limit int) ([]DeletionAudit, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	if limit < 1 {
		limit = 50
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, uuid::text, target_type, target_id, document_number,
		       source_reference, scope, reason, actor, created_at
		FROM %s.deletion_audits
		WHERE org_id = $1
		ORDER BY id DESC
		LIMIT $2`, s.configSchema()), org.ID, limit)
	if err != nil {
		return nil, fmt.Errorf("list deletion audits: %w", err)
	}
	defer rows.Close()

	audits := make([]DeletionAudit, 0, limit)
	for rows.Next() {
		var audit DeletionAudit
		if err := rows.Scan(
			&audit.ID, &audit.UUID, &audit.TargetType, &audit.TargetID,
			&audit.DocumentNumber, &audit.SourceReference, &audit.Scope,
			&audit.Reason, &audit.Actor, &audit.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan deletion audit: %w", err)
		}
		audits = append(audits, audit)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate deletion audits: %w", err)
	}
	return audits, nil
}

func validateDeletionTarget(targetType string, targetID int64) error {
	switch targetType {
	case DeletionTargetQuotation, DeletionTargetPurchaseOrder:
	default:
		return fmt.Errorf("%w: unknown target type %q", ErrDeletionInvalid, targetType)
	}
	if targetID < 1 {
		return fmt.Errorf("%w: target id must be positive", ErrDeletionInvalid)
	}
	return nil
}

func requireDeletionAdmin(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, userID int64) error {
	if userID < 1 {
		return ErrDeletionForbidden
	}
	var role string
	var active bool
	err := q.QueryRow(ctx, fmt.Sprintf(
		`SELECT role, is_active FROM %s.users WHERE id = $1 AND org_id = $2`, schema), userID, orgID).Scan(&role, &active)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrDeletionForbidden
	}
	if err != nil {
		return fmt.Errorf("read the actor of deletion: %w", err)
	}
	if role != "admin" || !active {
		return ErrDeletionForbidden
	}
	return nil
}

func loadDeletionFacts(ctx context.Context, q purchaseOrderQuerier, schema, orgID, targetType string, targetID int64) (deletionFacts, error) {
	var facts deletionFacts
	switch targetType {
	case DeletionTargetQuotation:
		quotation, err := loadDeletionQuotationFacts(ctx, q, schema, orgID, targetID)
		if err != nil {
			return deletionFacts{}, err
		}
		if quotation.ForeignLinkedPOs > 0 {
			return deletionFacts{}, ErrDeletionCrossOrgLinked
		}
		pos, err := loadDeletionChainPOs(ctx, q, schema, orgID, targetID)
		if err != nil {
			return deletionFacts{}, err
		}
		facts.Quotation = quotation
		facts.ChainPOs = pos
	case DeletionTargetPurchaseOrder:
		order, err := loadDeletionPOFacts(ctx, q, schema, orgID, targetID)
		if err != nil {
			return deletionFacts{}, err
		}
		facts.PO = order
		if order.QuotationID > 0 {
			quotation, err := loadDeletionQuotationFacts(ctx, q, schema, orgID, order.QuotationID)
			if err != nil {
				return deletionFacts{}, err
			}
			facts.Quotation = quotation
			pos, err := loadDeletionChainPOs(ctx, q, schema, orgID, order.QuotationID)
			if err != nil {
				return deletionFacts{}, err
			}
			facts.ChainPOs = pos
		}
	default:
		return deletionFacts{}, fmt.Errorf("%w: unknown target type %q", ErrDeletionInvalid, targetType)
	}
	return facts, nil
}

func loadDeletionQuotationFacts(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, id int64) (*deletionQuotationFacts, error) {
	var facts deletionQuotationFacts
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT q.id, q.uuid::text, q.quote_number, c.legal_name,
		       COALESCE((
		           SELECT array_agg(r.revision_number ORDER BY r.revision_number)
		           FROM %s.quotation_revisions r
		           WHERE r.quotation_id = q.id AND r.org_id = $2
		       ), ARRAY[]::smallint[]),
		       (SELECT COUNT(*) FROM %s.quotation_documents d
		        JOIN %s.quotation_revisions r ON r.id = d.revision_id AND r.org_id = d.org_id
		        WHERE r.quotation_id = q.id AND r.org_id = $2 AND d.org_id = $2),
		       (SELECT COUNT(*) FROM %s.purchase_orders f
		        WHERE f.quotation_id = q.id AND f.org_id <> $2)
		FROM %s.quotations q
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = $2
		WHERE q.id = $1 AND q.org_id = $2`, schema, schema, schema, schema, schema, schema), id, orgID).Scan(
		&facts.ID, &facts.UUID, &facts.QuoteNumber, &facts.CustomerName,
		&facts.Revisions, &facts.DocumentVersions, &facts.ForeignLinkedPOs,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrDeletionTargetNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load deletion quotation %d: %w", id, err)
	}
	return &facts, nil
}

func loadDeletionPOFacts(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, id int64) (*deletionPOFacts, error) {
	var facts deletionPOFacts
	var quotationID pgtype.Int8
	var sourceRevision pgtype.Int2
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT po.id, po.uuid::text, po.state, COALESCE(po.po_number, ''),
		       po.customer_name, po.version,
		       COALESCE(q.quote_number, po.former_quote_number, ''),
		       po.quotation_id,
		       COALESCE(po.former_quote_number, ''),
		       po.source_revision,
		       (SELECT COUNT(*) FROM %s.purchase_order_documents d
		        WHERE d.purchase_order_id = po.id AND d.org_id = $2),
		       (SELECT COUNT(*) FROM %s.purchase_order_corrections c
		        WHERE c.purchase_order_id = po.id AND c.org_id = $2),
		       (SELECT COUNT(*) FROM %s.purchase_order_items i
		        WHERE i.purchase_order_id = po.id AND i.org_id = $2)
		FROM %s.purchase_orders po
		LEFT JOIN %s.quotations q ON q.id = po.quotation_id AND q.org_id = po.org_id
		WHERE po.id = $1 AND po.org_id = $2`,
		schema, schema, schema, schema, schema), id, orgID).Scan(
		&facts.ID, &facts.UUID, &facts.State, &facts.PONumber,
		&facts.CustomerName, &facts.Version, &facts.QuoteNumber,
		&quotationID, &facts.FormerQuote, &sourceRevision,
		&facts.DocumentVersions, &facts.HistoryEntries, &facts.ItemLines,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrDeletionTargetNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load deletion purchase order %d: %w", id, err)
	}
	if sourceRevision.Valid {
		facts.SourceRevision = sourceRevision.Int16
	}
	if quotationID.Valid {
		facts.QuotationID = quotationID.Int64
	}
	facts.SourceMissing = !quotationID.Valid
	return &facts, nil
}

func loadDeletionChainPOs(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, quotationID int64) ([]deletionPOFacts, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT po.id, po.uuid::text, po.state, COALESCE(po.po_number, ''),
		       po.customer_name, po.version,
		       COALESCE(q.quote_number, po.former_quote_number, ''),
		       po.source_revision,
		       (SELECT COUNT(*) FROM %s.purchase_order_documents d
		        WHERE d.purchase_order_id = po.id AND d.org_id = $2),
		       (SELECT COUNT(*) FROM %s.purchase_order_corrections c
		        WHERE c.purchase_order_id = po.id AND c.org_id = $2),
		       (SELECT COUNT(*) FROM %s.purchase_order_items i
		        WHERE i.purchase_order_id = po.id AND i.org_id = $2)
		FROM %s.purchase_orders po
		JOIN %s.quotations q ON q.id = po.quotation_id AND q.org_id = po.org_id
		WHERE po.quotation_id = $1 AND po.org_id = $2
		ORDER BY po.id`, schema, schema, schema, schema, schema), quotationID, orgID)
	if err != nil {
		return nil, fmt.Errorf("list deletion chain purchase orders: %w", err)
	}
	defer rows.Close()

	pos := make([]deletionPOFacts, 0, 2)
	for rows.Next() {
		var order deletionPOFacts
		var sourceRevision pgtype.Int2
		if err := rows.Scan(
			&order.ID, &order.UUID, &order.State, &order.PONumber,
			&order.CustomerName, &order.Version, &order.QuoteNumber,
			&sourceRevision, &order.DocumentVersions, &order.HistoryEntries,
			&order.ItemLines,
		); err != nil {
			return nil, fmt.Errorf("scan deletion chain purchase order: %w", err)
		}
		if sourceRevision.Valid {
			order.SourceRevision = sourceRevision.Int16
		}
		order.QuotationID = quotationID
		pos = append(pos, order)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate deletion chain purchase orders: %w", err)
	}
	return pos, nil
}

func buildDeletionPreview(targetType string, facts deletionFacts) DeletionPreview {
	preview := DeletionPreview{TargetType: targetType}
	switch targetType {
	case DeletionTargetQuotation:
		quotation := facts.Quotation
		preview.TargetID = quotation.ID
		preview.TargetUUID = quotation.UUID
		preview.DocumentNumber = quotation.QuoteNumber
		preview.DocumentNumberLabel = DeletionDocumentNumberQuotation
		preview.QuoteNumber = quotation.QuoteNumber
		preview.CustomerName = quotation.CustomerName
		preview.State = "issued"
		preview.Fingerprint = quotationDeletionFingerprint(quotation, facts.ChainPOs)

		removed := []DeletionRecord{quotationDeletionRecord(*quotation)}
		preserved := make([]DeletionRecord, 0, len(facts.ChainPOs))
		for _, order := range facts.ChainPOs {
			preserved = append(preserved, purchaseOrderDeletionRecord(order))
		}
		preview.Scopes = []DeletionScopePlan{
			{
				Scope:             DeletionScopeRecord,
				Available:         true,
				RequiresChallenge: false,
				Removes:           removed,
				Preserves:         preserved,
			},
			{
				Scope:             DeletionScopeChain,
				Available:         len(facts.ChainPOs) > 0,
				UnavailableReason: unavailableReason(len(facts.ChainPOs) > 0, "This quotation has no connected purchase order, so whole-chain deletion would remove the same record."),
				RequiresChallenge: true,
				Removes:           append(append([]DeletionRecord{}, removed...), preserved...),
			},
		}
	case DeletionTargetPurchaseOrder:
		order := facts.PO
		preview.TargetID = order.ID
		preview.TargetUUID = order.UUID
		preview.PONumber = order.PONumber
		preview.CustomerName = order.CustomerName
		preview.State = order.State
		preview.SourceMissing = order.SourceMissing
		preview.Version = order.Version
		preview.QuoteNumber = order.QuoteNumber
		if strings.TrimSpace(order.PONumber) != "" {
			preview.DocumentNumber = order.PONumber
			preview.DocumentNumberLabel = DeletionDocumentNumberPONumber
		} else {
			preview.DocumentNumber = order.QuoteNumber
			preview.DocumentNumberLabel = DeletionDocumentNumberSource
		}
		preview.Fingerprint = purchaseOrderDeletionFingerprint(order, facts.Quotation, facts.ChainPOs)

		chain := make([]DeletionRecord, 0, 1+len(facts.ChainPOs))
		if facts.Quotation != nil {
			chain = append(chain, quotationDeletionRecord(*facts.Quotation))
		}
		for _, connected := range facts.ChainPOs {
			chain = append(chain, purchaseOrderDeletionRecord(connected))
		}
		if len(chain) == 0 {
			chain = append(chain, purchaseOrderDeletionRecord(*order))
		}
		preserved := []DeletionRecord{}
		if facts.Quotation != nil {
			preserved = append(preserved, quotationDeletionRecord(*facts.Quotation))
		}
		chainAvailable := facts.Quotation != nil && facts.Quotation.ForeignLinkedPOs == 0
		chainReason := "This purchase order already has no source quotation, so there is no chain to remove."
		if facts.Quotation != nil && facts.Quotation.ForeignLinkedPOs > 0 {
			chainReason = "The source quotation is followed by a purchase order in another organization, so the chain cannot be deleted here."
		}
		preview.Scopes = []DeletionScopePlan{
			{
				Scope:             DeletionScopeRecord,
				Available:         true,
				RequiresChallenge: false,
				Removes:           []DeletionRecord{purchaseOrderDeletionRecord(*order)},
				Preserves:         preserved,
			},
			{
				Scope:             DeletionScopeChain,
				Available:         chainAvailable,
				UnavailableReason: unavailableReason(chainAvailable, chainReason),
				RequiresChallenge: true,
				Removes:           chain,
			},
		}
	}
	return preview
}

func unavailableReason(available bool, reason string) string {
	if available {
		return ""
	}
	return reason
}

func quotationDeletionRecord(facts deletionQuotationFacts) DeletionRecord {
	revisions := append([]int16{}, facts.Revisions...)
	sort.Slice(revisions, func(i, j int) bool { return revisions[i] < revisions[j] })
	label := "Quotation " + facts.QuoteNumber
	if facts.QuoteNumber == "" {
		label = fmt.Sprintf("Quotation %d", facts.ID)
	}
	return DeletionRecord{
		Type:             DeletionTargetQuotation,
		ID:               facts.ID,
		UUID:             facts.UUID,
		DocumentNumber:   facts.QuoteNumber,
		Label:            label,
		State:            "issued",
		Revisions:        revisions,
		DocumentVersions: facts.DocumentVersions,
	}
}

func purchaseOrderDeletionRecord(facts deletionPOFacts) DeletionRecord {
	label := "Purchase order " + facts.PONumber
	if strings.TrimSpace(facts.PONumber) == "" {
		label = fmt.Sprintf("Purchase order draft %d", facts.ID)
	}
	return DeletionRecord{
		Type:             DeletionTargetPurchaseOrder,
		ID:               facts.ID,
		UUID:             facts.UUID,
		DocumentNumber:   facts.PONumber,
		SourceReference:  facts.QuoteNumber,
		Label:            label,
		State:            facts.State,
		Version:          facts.Version,
		DocumentVersions: facts.DocumentVersions,
		HistoryEntries:   facts.HistoryEntries,
	}
}

func quotationDeletionFingerprint(quotation *deletionQuotationFacts, pos []deletionPOFacts) string {
	parts := []string{
		"v1",
		"target=" + DeletionTargetQuotation,
		"quotation_id=" + strconv.FormatInt(quotation.ID, 10),
		"quotation_uuid=" + deletionFingerprintValue(quotation.UUID),
		"quotation_number=" + deletionFingerprintValue(quotation.QuoteNumber),
		"revisions=" + deletionFingerprintValue(deletionRevisionList(quotation.Revisions)),
		"quotation_documents=" + strconv.Itoa(quotation.DocumentVersions),
	}
	ordered := append([]deletionPOFacts{}, pos...)
	sort.Slice(ordered, func(i, j int) bool { return ordered[i].ID < ordered[j].ID })
	for _, order := range ordered {
		prefix := fmt.Sprintf("purchase_order_%d_", order.ID)
		parts = append(parts,
			prefix+"version="+strconv.FormatInt(order.Version, 10),
			prefix+"state="+deletionFingerprintValue(order.State),
			prefix+"number="+deletionFingerprintValue(order.PONumber),
			prefix+"documents="+strconv.Itoa(order.DocumentVersions),
			prefix+"history="+strconv.Itoa(order.HistoryEntries),
			prefix+"lines="+strconv.Itoa(order.ItemLines),
		)
	}
	return strings.Join(parts, ";")
}

func purchaseOrderDeletionFingerprint(order *deletionPOFacts, quotation *deletionQuotationFacts, pos []deletionPOFacts) string {
	ownPrefix := fmt.Sprintf("purchase_order_%d_", order.ID)
	parts := []string{
		"v1",
		"target=" + DeletionTargetPurchaseOrder,
		"purchase_order_id=" + strconv.FormatInt(order.ID, 10),
		"purchase_order_uuid=" + deletionFingerprintValue(order.UUID),
		"purchase_order_version=" + strconv.FormatInt(order.Version, 10),
		"purchase_order_state=" + deletionFingerprintValue(order.State),
		"purchase_order_number=" + deletionFingerprintValue(order.PONumber),
		"source_missing=" + deletionFingerprintValue(strconv.FormatBool(order.SourceMissing)),
		"source_revision=" + strconv.Itoa(int(order.SourceRevision)),
		ownPrefix + "documents=" + strconv.Itoa(order.DocumentVersions),
		ownPrefix + "history=" + strconv.Itoa(order.HistoryEntries),
		ownPrefix + "lines=" + strconv.Itoa(order.ItemLines),
	}
	if quotation != nil {
		parts = append(parts,
			"quotation_id="+strconv.FormatInt(quotation.ID, 10),
			"quotation_uuid="+deletionFingerprintValue(quotation.UUID),
			"quotation_number="+deletionFingerprintValue(quotation.QuoteNumber),
			"revisions="+deletionFingerprintValue(deletionRevisionList(quotation.Revisions)),
			"quotation_documents="+strconv.Itoa(quotation.DocumentVersions),
		)
		ordered := append([]deletionPOFacts{}, pos...)
		sort.Slice(ordered, func(i, j int) bool { return ordered[i].ID < ordered[j].ID })
		for _, connected := range ordered {
			if connected.ID == order.ID {
				continue
			}
			prefix := fmt.Sprintf("purchase_order_%d_", connected.ID)
			parts = append(parts,
				prefix+"version="+strconv.FormatInt(connected.Version, 10),
				prefix+"state="+deletionFingerprintValue(connected.State),
				prefix+"number="+deletionFingerprintValue(connected.PONumber),
				prefix+"documents="+strconv.Itoa(connected.DocumentVersions),
				prefix+"history="+strconv.Itoa(connected.HistoryEntries),
				prefix+"lines="+strconv.Itoa(connected.ItemLines),
			)
		}
	}
	return strings.Join(parts, ";")
}

func deletionRevisionList(revisions []int16) string {
	ordered := append([]int16{}, revisions...)
	sort.Slice(ordered, func(i, j int) bool { return ordered[i] < ordered[j] })
	values := make([]string, 0, len(ordered))
	for _, revision := range ordered {
		values = append(values, strconv.Itoa(int(revision)))
	}
	return strings.Join(values, ",")
}

func deletionFingerprintValue(value string) string {
	return url.QueryEscape(value)
}

func deletionFingerprintDecode(value string) string {
	decoded, err := url.QueryUnescape(value)
	if err != nil {
		return value
	}
	return decoded
}

func deletionFingerprintChanges(before, after string) []DeletionChange {
	beforeValues := deletionFingerprintSegments(before)
	afterValues := deletionFingerprintSegments(after)
	seen := map[string]bool{}
	changes := make([]DeletionChange, 0, 4)
	for _, key := range deletionFingerprintOrder(after) {
		seen[key] = true
		oldValue, had := beforeValues[key]
		newValue := afterValues[key]
		if had && oldValue == newValue {
			continue
		}
		changes = append(changes, DeletionChange{
			Field: key, Label: deletionChangeLabel(key),
			Before: oldValue, After: newValue,
		})
	}
	for _, key := range deletionFingerprintOrder(before) {
		if seen[key] {
			continue
		}
		changes = append(changes, DeletionChange{
			Field: key, Label: deletionChangeLabel(key),
			Before: beforeValues[key], After: "",
		})
	}
	return changes
}

func deletionFingerprintSegments(fingerprint string) map[string]string {
	values := map[string]string{}
	for _, segment := range strings.Split(fingerprint, ";") {
		key, value, ok := strings.Cut(segment, "=")
		if !ok || key == "" {
			continue
		}
		values[key] = deletionFingerprintDecode(value)
	}
	return values
}

func deletionFingerprintOrder(fingerprint string) []string {
	order := make([]string, 0, 8)
	for _, segment := range strings.Split(fingerprint, ";") {
		key, _, ok := strings.Cut(segment, "=")
		if !ok || key == "" {
			continue
		}
		order = append(order, key)
	}
	return order
}

func deletionChangeLabel(key string) string {
	switch key {
	case "quotation_id":
		return "Source quotation"
	case "quotation_uuid":
		return "Source quotation identity"
	case "quotation_number":
		return "Quotation number"
	case "revisions":
		return "Quotation revisions"
	case "quotation_documents":
		return "Quotation documents"
	case "source_missing":
		return "Source link"
	case "source_revision":
		return "Source revision"
	case "purchase_order_version":
		return "Purchase order version"
	case "purchase_order_state":
		return "Purchase order state"
	case "purchase_order_number":
		return "Customer PO number"
	case "purchase_order_id":
		return "Purchase order"
	case "purchase_order_uuid":
		return "Purchase order identity"
	}
	if rest, ok := strings.CutPrefix(key, "purchase_order_"); ok {
		id, field, found := strings.Cut(rest, "_")
		if found {
			switch field {
			case "version":
				return "Purchase order " + id + " version"
			case "state":
				return "Purchase order " + id + " state"
			case "number":
				return "Purchase order " + id + " customer number"
			case "documents":
				return "Purchase order " + id + " attachments"
			case "history":
				return "Purchase order " + id + " history"
			case "lines":
				return "Purchase order " + id + " lines"
			}
		}
	}
	return key
}

func purgeExpiredDeletionChallenges(ctx context.Context, q purchaseOrderQuerier, schema, orgID, keepID string) error {
	query := fmt.Sprintf(`
		DELETE FROM %s.deletion_challenges
		WHERE org_id = $1 AND expires_at <= $2`, schema)
	args := []any{orgID, time.Now()}
	if keepID != "" {
		query += ` AND id <> $3`
		args = append(args, keepID)
	}
	if _, err := q.Exec(ctx, query, args...); err != nil {
		return fmt.Errorf("purge expired deletion challenges: %w", err)
	}
	return nil
}

func dropExpiredDeletionChallenge(ctx context.Context, q purchaseOrderQuerier, schema, orgID, challengeID string) (bool, error) {
	tag, err := q.Exec(ctx, fmt.Sprintf(`
		DELETE FROM %s.deletion_challenges
		WHERE id = $1 AND org_id = $2 AND expires_at <= $3`, schema),
		challengeID, orgID, time.Now())
	if err != nil {
		return false, fmt.Errorf("remove expired deletion challenge: %w", err)
	}
	return tag.RowsAffected() == 1, nil
}

func purgeDeletionChainChallenges(ctx context.Context, tx pgx.Tx, schema, orgID string, facts deletionFacts) error {
	types := make([]string, 0, 2+len(facts.ChainPOs))
	ids := make([]int64, 0, 2+len(facts.ChainPOs))
	add := func(targetType string, id int64) {
		for index := range ids {
			if types[index] == targetType && ids[index] == id {
				return
			}
		}
		types = append(types, targetType)
		ids = append(ids, id)
	}
	if facts.Quotation != nil {
		add(DeletionTargetQuotation, facts.Quotation.ID)
	}
	if facts.PO != nil {
		add(DeletionTargetPurchaseOrder, facts.PO.ID)
	}
	for _, order := range facts.ChainPOs {
		add(DeletionTargetPurchaseOrder, order.ID)
	}
	if len(ids) == 0 {
		return nil
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		DELETE FROM %s.deletion_challenges c
		WHERE c.org_id = $1
		  AND (c.target_type, c.target_id) IN (
		      SELECT target_type, target_id
		      FROM unnest($2::text[], $3::bigint[]) AS target(target_type, target_id)
		  )`, schema), orgID, types, ids); err != nil {
		return fmt.Errorf("purge deletion chain challenges: %w", err)
	}
	return nil
}

func checkDeletionChallenge(ctx context.Context, tx pgx.Tx, schema, orgID string, input DeletionConfirmInput, preview DeletionPreview) (string, error) {
	if input.Scope != DeletionScopeChain {
		return "", nil
	}
	if strings.TrimSpace(input.ChallengeID) == "" {
		return "", ErrDeletionChallengeRequired
	}
	if !isUUIDText(input.ChallengeID) {
		return "", ErrDeletionChallengeInvalid
	}
	var fingerprint, lettersHash, targetType string
	var targetID int64
	var scope string
	var expiresAt time.Time
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT target_type, target_id, scope, fingerprint, letters_sha256,
		       expires_at
		FROM %s.deletion_challenges
		WHERE id = $1 AND org_id = $2
		FOR UPDATE`, schema), input.ChallengeID, orgID).Scan(
		&targetType, &targetID, &scope, &fingerprint, &lettersHash,
		&expiresAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrDeletionChallengeInvalid
	}
	if err != nil {
		return "", fmt.Errorf("read deletion challenge: %w", err)
	}
	if targetType != preview.TargetType || targetID != preview.TargetID || scope != DeletionScopeChain {
		return "", ErrDeletionChallengeInvalid
	}
	if !time.Now().Before(expiresAt) {
		return "", ErrDeletionChallengeExpired
	}
	if fingerprint != preview.Fingerprint {
		return "", &DeletionChainChangedError{
			Changes: deletionFingerprintChanges(fingerprint, preview.Fingerprint),
		}
	}
	if deletionLettersHash(input.ChallengeLetters) != lettersHash {
		return "", ErrDeletionChallengeInvalid
	}
	return input.ChallengeID, nil
}

func removeDeletionTargets(ctx context.Context, tx pgx.Tx, schema, orgID string, input DeletionConfirmInput, facts deletionFacts, plan DeletionScopePlan) ([]DeletionRecord, error) {
	removed := make([]DeletionRecord, 0, len(plan.Removes))
	switch input.TargetType {
	case DeletionTargetQuotation:
		if input.Scope == DeletionScopeRecord {
			if err := releaseDeletionQuotationPOs(ctx, tx, schema, orgID, *facts.Quotation, input.ActorID); err != nil {
				return nil, err
			}
		} else {
			for _, order := range facts.ChainPOs {
				if err := deleteDeletionPurchaseOrder(ctx, tx, schema, orgID, order.ID); err != nil {
					return nil, err
				}
			}
		}
		tag, err := tx.Exec(ctx, fmt.Sprintf(
			"DELETE FROM %s.quotations WHERE id = $1 AND org_id = $2", schema), input.TargetID, orgID)
		if err != nil {
			if isMissingQuotationConflict(err) {
				return nil, ErrDeletionCrossOrgLinked
			}
			return nil, fmt.Errorf("delete quotation %d: %w", input.TargetID, err)
		}
		if tag.RowsAffected() != 1 {
			return nil, ErrDeletionTargetNotFound
		}
	case DeletionTargetPurchaseOrder:
		order := facts.PO
		if err := deleteDeletionPurchaseOrder(ctx, tx, schema, orgID, order.ID); err != nil {
			return nil, err
		}
		if input.Scope == DeletionScopeChain && facts.Quotation != nil {
			for _, sibling := range facts.ChainPOs {
				if sibling.ID == order.ID {
					continue
				}
				if err := deleteDeletionPurchaseOrder(ctx, tx, schema, orgID, sibling.ID); err != nil {
					return nil, err
				}
			}
			tag, err := tx.Exec(ctx, fmt.Sprintf(
				"DELETE FROM %s.quotations WHERE id = $1 AND org_id = $2", schema), facts.Quotation.ID, orgID)
			if err != nil {
				if isMissingQuotationConflict(err) {
					return nil, ErrDeletionCrossOrgLinked
				}
				return nil, fmt.Errorf("delete quotation %d: %w", facts.Quotation.ID, err)
			}
			if tag.RowsAffected() != 1 {
				return nil, ErrDeletionTargetNotFound
			}
		}
	}
	removed = append(removed, plan.Removes...)
	return removed, nil
}

func releaseDeletionQuotationPOs(ctx context.Context, tx pgx.Tx, schema, orgID string, quotation deletionQuotationFacts, actor int64) error {
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			former_quotation_id = $3,
			former_quotation_uuid = $4::uuid,
			former_quote_number = $5,
			-- Each PO keeps the exact revision it followed, not the
			-- quotation's latest one.
			former_source_revision = source_revision,
			quotation_id = NULL,
			updated_by = $6,
			updated_at = NOW()
		WHERE quotation_id = $1 AND org_id = $2`, schema),
		quotation.ID, orgID, quotation.ID, quotation.UUID,
		quotation.QuoteNumber, actor,
	); err != nil {
		return fmt.Errorf("release quotation %d purchase orders: %w", quotation.ID, err)
	}
	return nil
}

func deleteDeletionPurchaseOrder(ctx context.Context, tx pgx.Tx, schema, orgID string, id int64) error {
	tag, err := tx.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.purchase_orders WHERE id = $1 AND org_id = $2", schema), id, orgID)
	if err != nil {
		return fmt.Errorf("delete purchase order %d: %w", id, err)
	}
	if tag.RowsAffected() != 1 {
		return ErrDeletionTargetNotFound
	}
	return nil
}

func insertDeletionAudits(ctx context.Context, tx pgx.Tx, schema, orgID string, input DeletionConfirmInput, removed []DeletionRecord) ([]int64, error) {
	ids := make([]int64, 0, len(removed))
	for _, record := range removed {
		var id int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.deletion_audits (
				org_id, target_type, target_id, target_uuid, document_number,
				source_reference, scope, reason, actor
			) VALUES ($1,$2,$3,$4::uuid,$5,$6,$7,$8,$9)
			RETURNING id`, schema),
			orgID, record.Type, record.ID, record.UUID,
			record.DocumentNumber, record.SourceReference, input.Scope,
			input.Reason, input.ActorID,
		).Scan(&id); err != nil {
			return nil, fmt.Errorf("store deletion audit for %s %d: %w", record.Type, record.ID, err)
		}
		ids = append(ids, id)
	}
	return ids, nil
}

func lockDeletionChain(ctx context.Context, tx pgx.Tx, schema, orgID, targetType string, targetID int64) error {
	root := fmt.Sprintf("%s:%d", targetType, targetID)
	var peekedQuotationID int64
	if targetType == DeletionTargetPurchaseOrder {
		var quotationID pgtype.Int8
		err := tx.QueryRow(ctx, fmt.Sprintf(
			"SELECT quotation_id FROM %s.purchase_orders WHERE id = $1 AND org_id = $2",
			schema), targetID, orgID).Scan(&quotationID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrDeletionTargetNotFound
		}
		if err != nil {
			return fmt.Errorf("resolve deletion chain root: %w", err)
		}
		if quotationID.Valid {
			peekedQuotationID = quotationID.Int64
			root = fmt.Sprintf("%s:%d", DeletionTargetQuotation, peekedQuotationID)
		}
	}
	if _, err := tx.Exec(ctx,
		`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
		"po-deletion:"+orgID+":"+root,
	); err != nil {
		return fmt.Errorf("lock deletion chain: %w", err)
	}

	var quotationID int64
	switch targetType {
	case DeletionTargetQuotation:
		quotationID = targetID
	case DeletionTargetPurchaseOrder:
		if peekedQuotationID > 0 {
			var parent int64
			err := tx.QueryRow(ctx, fmt.Sprintf(
				"SELECT id FROM %s.quotations WHERE id = $1 AND org_id = $2 FOR UPDATE", schema),
				peekedQuotationID, orgID).Scan(&parent)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("lock deletion quotation %d: %w", peekedQuotationID, err)
			}
		}
		var live pgtype.Int8
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			SELECT quotation_id FROM %s.purchase_orders
			WHERE id = $1 AND org_id = $2 FOR UPDATE`, schema),
			targetID, orgID).Scan(&live); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrDeletionTargetNotFound
			}
			return fmt.Errorf("lock deletion purchase order %d: %w", targetID, err)
		}
		liveQuotationID := int64(0)
		if live.Valid {
			liveQuotationID = live.Int64
		}
		if liveQuotationID != peekedQuotationID {
			return &DeletionChainChangedError{Changes: []DeletionChange{{
				Field:  "quotation_id",
				Label:  deletionChangeLabel("quotation_id"),
				Before: deletionSourceLinkValue(peekedQuotationID),
				After:  deletionSourceLinkValue(liveQuotationID),
			}}}
		}
		quotationID = liveQuotationID
	}
	if quotationID > 0 {
		var exists int64
		err := tx.QueryRow(ctx, fmt.Sprintf(
			"SELECT id FROM %s.quotations WHERE id = $1 AND org_id = $2 FOR UPDATE", schema), quotationID, orgID).Scan(&exists)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrDeletionTargetNotFound
		}
		if err != nil {
			return fmt.Errorf("lock deletion quotation %d: %w", quotationID, err)
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			SELECT id FROM %s.purchase_orders
			WHERE quotation_id = $1 AND org_id = $2 ORDER BY id FOR UPDATE`, schema),
			quotationID, orgID); err != nil {
			return fmt.Errorf("lock deletion chain purchase orders: %w", err)
		}
	}
	return nil
}

func deletionSourceLinkValue(quotationID int64) string {
	if quotationID == 0 {
		return ""
	}
	return strconv.FormatInt(quotationID, 10)
}

func newDeletionLetters() (string, error) {
	alphabetSize := len(deletionChallengeAlphabet)
	limit := 256 - (256 % alphabetSize)
	letters := make([]byte, 0, DeletionChallengeLength)
	buffer := make([]byte, DeletionChallengeLength*2)
	for len(letters) < DeletionChallengeLength {
		if _, err := rand.Read(buffer); err != nil {
			return "", fmt.Errorf("generate deletion challenge: %w", err)
		}
		for _, value := range buffer {
			if int(value) >= limit {
				continue
			}
			letters = append(letters, deletionChallengeAlphabet[int(value)%alphabetSize])
			if len(letters) == DeletionChallengeLength {
				break
			}
		}
	}
	return string(letters), nil
}

func deletionLettersHash(letters string) string {
	sum := sha256.Sum256([]byte(strings.ToUpper(strings.TrimSpace(letters))))
	return hex.EncodeToString(sum[:])
}

func isUUIDText(value string) bool {
	if len(value) != 36 {
		return false
	}
	for index, char := range value {
		switch index {
		case 8, 13, 18, 23:
			if char != '-' {
				return false
			}
		default:
			if !((char >= '0' && char <= '9') || (char >= 'a' && char <= 'f') || (char >= 'A' && char <= 'F')) {
				return false
			}
		}
	}
	return true
}
