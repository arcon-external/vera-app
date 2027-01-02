package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/currency"
)

var ErrDraftNotFound = errors.New("draft not found")

var ErrDraftCustomerUnknown = errors.New("client not found")

type Draft struct {
	UpdatedAt    time.Time
	CreatedAt    time.Time
	Payload      json.RawMessage
	Label        string
	Subject      string
	CustomerName string
	Currency     string
	ID           int64
	CustomerID   *int64
	ItemCount    int
}

type DraftSummary struct {
	UpdatedAt    time.Time
	Label        string
	Subject      string
	CustomerName string
	ID           int64
	ItemCount    int
}

func checkDraftCurrency(currencyCode string) (string, error) {
	code := strings.ToUpper(strings.TrimSpace(currencyCode))
	if code == "" {
		code = currency.DefaultCode
	}
	if _, ok := currency.Lookup(code); !ok {
		return "", fmt.Errorf("draft currency %q is not supported (want one of: %s)",
			currencyCode, strings.Join(currency.Codes(), ", "))
	}
	return code, nil
}

func (s *Store) CreateDraft(
	ctx context.Context,
	userID int64,
	label, subject, customerName string,
	customerID *int64,
	itemCount int,
	currencyCode string,
	payload json.RawMessage,
) (Draft, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return Draft{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Draft{}, err
	}
	if len(payload) == 0 {
		return Draft{}, fmt.Errorf("draft payload is required")
	}
	if itemCount < 0 {
		return Draft{}, fmt.Errorf("draft item count cannot be negative")
	}
	code, err := checkDraftCurrency(currencyCode)
	if err != nil {
		return Draft{}, err
	}
	if customerID != nil {
		if err := s.requireClient(ctx, *customerID); err != nil {
			return Draft{}, err
		}
	}

	var draft Draft
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_drafts
		       (org_id, user_id, label, subject, customer_name, customer_id, item_count, currency, payload)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		RETURNING id, label, subject, customer_name, customer_id, item_count,
		          currency, payload, created_at, updated_at`, s.configSchema()),
		org.ID, userID, label, subject, customerName, customerID, itemCount, code, payload).
		Scan(&draft.ID, &draft.Label, &draft.Subject, &draft.CustomerName,
			&draft.CustomerID, &draft.ItemCount, &draft.Currency, &draft.Payload,
			&draft.CreatedAt, &draft.UpdatedAt)
	if err != nil {
		return Draft{}, fmt.Errorf("create draft: %w", err)
	}
	return draft, nil
}

func (s *Store) UpdateDraft(
	ctx context.Context,
	draftID, userID int64,
	label, subject, customerName string,
	customerID *int64,
	itemCount int,
	payload json.RawMessage,
) (Draft, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return Draft{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Draft{}, err
	}
	if len(payload) == 0 {
		return Draft{}, fmt.Errorf("draft payload is required")
	}
	if itemCount < 0 {
		return Draft{}, fmt.Errorf("draft item count cannot be negative")
	}
	if customerID != nil {
		if err := s.requireClient(ctx, *customerID); err != nil {
			return Draft{}, err
		}
	}

	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return Draft{}, fmt.Errorf("begin draft update: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var draft Draft
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_drafts
		SET label = $3, subject = $4, customer_name = $5, customer_id = $6,
		    item_count = $7, payload = $8, updated_at = NOW()
		WHERE id = $1 AND user_id = $2 AND org_id = $9
		RETURNING id, label, subject, customer_name, customer_id, item_count,
		          currency, payload, created_at, updated_at`, schema),
		draftID, userID, label, subject, customerName, customerID, itemCount, payload, org.ID).
		Scan(&draft.ID, &draft.Label, &draft.Subject, &draft.CustomerName,
			&draft.CustomerID, &draft.ItemCount, &draft.Currency, &draft.Payload,
			&draft.CreatedAt, &draft.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Draft{}, ErrDraftNotFound
	}
	if err != nil {
		return Draft{}, fmt.Errorf("update draft: %w", err)
	}
	contentHash, err := HashCanonicalJSON(draft.Payload)
	if err != nil {
		return Draft{}, fmt.Errorf("hash draft: %w", err)
	}
	if err := markStaleApprovalsTx(ctx, tx, schema, org.ID,
		ApprovalDocQuotationDraft, draft.ID, contentHash); err != nil {
		return Draft{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Draft{}, fmt.Errorf("commit draft update: %w", err)
	}
	return draft, nil
}

func (s *Store) ListDrafts(ctx context.Context, userID int64) ([]DraftSummary, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, label, subject, customer_name, item_count, updated_at
		FROM %s.quotation_drafts
		WHERE user_id = $1 AND org_id = $2
		ORDER BY updated_at DESC, id DESC`, s.configSchema()), userID, org.ID)
	if err != nil {
		return nil, fmt.Errorf("list drafts: %w", err)
	}
	defer rows.Close()

	drafts := make([]DraftSummary, 0, 16)
	for rows.Next() {
		var draft DraftSummary
		if err := rows.Scan(&draft.ID, &draft.Label, &draft.Subject,
			&draft.CustomerName, &draft.ItemCount, &draft.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan draft summary: %w", err)
		}
		drafts = append(drafts, draft)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate drafts: %w", err)
	}
	return drafts, nil
}

type DraftListPage struct {
	Drafts     []DraftSummary
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

func (s *Store) ListDraftsPage(ctx context.Context, userID int64, query ListQuery) (DraftListPage, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return DraftListPage{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return DraftListPage{}, err
	}
	page, pageSize, offset, err := normalizeListQuery(query)
	if err != nil {
		return DraftListPage{}, err
	}
	args := make([]any, 0, 2+5+2)
	args = append(args, userID, org.ID)
	searchClause, err := listSearchClause(query.Search,
		[]string{"label", "customer_name", "subject"}, &args)
	if err != nil {
		return DraftListPage{}, err
	}
	where := " WHERE user_id = $1 AND org_id = $2" + searchClause
	schema := s.configSchema()

	pageArgs := append(append([]any(nil), args...), pageSize, offset)
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, label, subject, customer_name, item_count, updated_at,
		       COUNT(*) OVER() AS total_count
		FROM %s.quotation_drafts%s
		ORDER BY updated_at DESC, id DESC
		LIMIT $%d OFFSET $%d`, schema, where, len(args)+1, len(args)+2),
		pageArgs...)
	if err != nil {
		return DraftListPage{}, fmt.Errorf("list drafts page: %w", err)
	}
	defer rows.Close()

	var total int
	drafts := make([]DraftSummary, 0, pageSize)
	for rows.Next() {
		var draft DraftSummary
		var rowTotal int
		if err := rows.Scan(&draft.ID, &draft.Label, &draft.Subject,
			&draft.CustomerName, &draft.ItemCount, &draft.UpdatedAt, &rowTotal); err != nil {
			return DraftListPage{}, fmt.Errorf("scan draft summary page: %w", err)
		}
		total = rowTotal
		drafts = append(drafts, draft)
	}
	if err := rows.Err(); err != nil {
		return DraftListPage{}, fmt.Errorf("iterate draft summaries page: %w", err)
	}
	if len(drafts) == 0 && offset > 0 {
		if err := pool.QueryRow(ctx,
			"SELECT COUNT(*) FROM "+schema+".quotation_drafts"+where, args...).
			Scan(&total); err != nil {
			return DraftListPage{}, fmt.Errorf("count drafts: %w", err)
		}
	}
	return DraftListPage{
		Drafts:     drafts,
		Page:       page,
		PageSize:   pageSize,
		Total:      total,
		TotalPages: listTotalPages(total, pageSize),
	}, nil
}

func (s *Store) GetDraft(ctx context.Context, draftID, userID int64) (Draft, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return Draft{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Draft{}, err
	}
	var draft Draft
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, label, subject, customer_name, customer_id, item_count,
		       currency, payload, created_at, updated_at
		FROM %s.quotation_drafts
		WHERE id = $1 AND user_id = $2 AND org_id = $3`, s.configSchema()),
		draftID, userID, org.ID).Scan(&draft.ID, &draft.Label, &draft.Subject,
		&draft.CustomerName, &draft.CustomerID, &draft.ItemCount, &draft.Currency, &draft.Payload,
		&draft.CreatedAt, &draft.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Draft{}, ErrDraftNotFound
	}
	if err != nil {
		return Draft{}, fmt.Errorf("get draft: %w", err)
	}
	return draft, nil
}

func (s *Store) DeleteDraft(ctx context.Context, draftID, userID int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(`
		DELETE FROM %s.quotation_drafts WHERE id = $1 AND user_id = $2 AND org_id = $3`,
		s.configSchema()), draftID, userID, org.ID)
	if err != nil {
		return fmt.Errorf("delete draft: %w", err)
	}
	if command.RowsAffected() == 0 {
		return ErrDraftNotFound
	}
	return nil
}

func (s *Store) DeleteUserDrafts(ctx context.Context, userID int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.quotation_drafts WHERE user_id = $1 AND org_id = $2`, s.configSchema()),
		userID, org.ID); err != nil {
		return fmt.Errorf("delete user drafts: %w", err)
	}
	return nil
}

func (s *Store) requireClient(ctx context.Context, customerCode int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	var exists bool
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT EXISTS (SELECT 1 FROM %s.customers WHERE customer_code = $1 AND org_id = $2)", s.configSchema()),
		customerCode, org.ID).Scan(&exists); err != nil {
		return fmt.Errorf("check client %d: %w", customerCode, err)
	}
	if !exists {
		return fmt.Errorf("%w: client %d", ErrDraftCustomerUnknown, customerCode)
	}
	return nil
}

func DraftDisplayName(label, subject, customerName string) string {
	for _, candidate := range []string{label, subject, customerName} {
		if trimmed := strings.TrimSpace(candidate); trimmed != "" {
			return trimmed
		}
	}
	return "Untitled draft"
}
