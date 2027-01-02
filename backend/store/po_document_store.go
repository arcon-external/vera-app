package store

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"path"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const PurchaseOrderDocumentContentType = "application/pdf"

type PurchaseOrderDocumentUpload struct {
	PurchaseOrderID int64
	Data            []byte
	Filename        string
	UploadedBy      int64
}

type PurchaseOrderDocumentRemoval struct {
	PurchaseOrderID int64
	RemovedBy       int64
	Confirmed       bool
}

type PurchaseOrderDocument struct {
	UUID             string
	OrgID            string
	OriginalFilename string
	ContentType      string
	SHA256           string
	Data             []byte
	ID               int64
	PurchaseOrderID  int64
	Version          int32
	SizeBytes        int64
	UploadedBy       int64
	UploadedAt       time.Time
	Active           bool
	ReplacedAt       *time.Time
	RemovedAt        *time.Time
	RemovedBy        *int64
}

type PurchaseOrderDocumentState struct {
	Active   *PurchaseOrderDocument
	Versions []PurchaseOrderDocument
}

func (s *Store) AttachPurchaseOrderDocument(ctx context.Context, input PurchaseOrderDocumentUpload) (PurchaseOrderDocument, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	if input.PurchaseOrderID < 1 {
		return PurchaseOrderDocument{}, ErrPurchaseOrderNotFound
	}
	if input.UploadedBy < 1 {
		return PurchaseOrderDocument{}, fmt.Errorf("%w: the uploader is required", ErrPurchaseOrderDocumentInvalid)
	}
	if err := ValidatePurchaseOrderPDF(input.Data); err != nil {
		return PurchaseOrderDocument{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	schema := s.configSchema()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("begin purchase order document transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := lockPurchaseOrderForDocument(ctx, tx, schema, org.ID, input.PurchaseOrderID); err != nil {
		return PurchaseOrderDocument{}, err
	}
	tag, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_order_documents
		SET active = FALSE, replaced_at = NOW()
		WHERE purchase_order_id = $1 AND org_id = $2 AND active`, schema), input.PurchaseOrderID, org.ID)
	if err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("close the active purchase order document: %w", err)
	}
	if tag.RowsAffected() > 1 {
		return PurchaseOrderDocument{}, fmt.Errorf("purchase order %d had %d active documents despite the active-pointer index",
			input.PurchaseOrderID, tag.RowsAffected())
	}

	var version int32
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT COALESCE(MAX(version), 0) + 1
		FROM %s.purchase_order_documents
		WHERE purchase_order_id = $1 AND org_id = $2`, schema), input.PurchaseOrderID, org.ID).Scan(&version); err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("allocate purchase order document version: %w", err)
	}

	sum := sha256.Sum256(input.Data)
	filename := cleanPurchaseOrderDocumentFilename(input.Filename)
	document := PurchaseOrderDocument{
		OrgID:            org.ID,
		PurchaseOrderID:  input.PurchaseOrderID,
		Version:          version,
		Data:             input.Data,
		SHA256:           hex.EncodeToString(sum[:]),
		SizeBytes:        int64(len(input.Data)),
		ContentType:      PurchaseOrderDocumentContentType,
		OriginalFilename: filename,
		UploadedBy:       input.UploadedBy,
		Active:           true,
	}
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_documents (
			org_id, purchase_order_id, version, pdf_data, sha256, size_bytes,
			content_type, original_filename, uploaded_by, active
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)
		RETURNING id, uuid::text, uploaded_at`, schema),
		org.ID, input.PurchaseOrderID, version, input.Data, document.SHA256,
		document.SizeBytes, document.ContentType, filename, input.UploadedBy,
	).Scan(&document.ID, &document.UUID, &document.UploadedAt)
	if err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("store purchase order document: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("commit purchase order document: %w", err)
	}
	return document, nil
}

func (s *Store) GetPurchaseOrderDocumentState(ctx context.Context, purchaseOrderID int64) (PurchaseOrderDocumentState, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderDocumentState{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderDocumentState{}, err
	}
	schema := s.configSchema()
	if err := requirePurchaseOrderInOrg(ctx, pool, schema, org.ID, purchaseOrderID); err != nil {
		if errors.Is(err, ErrPurchaseOrderNotFound) {
			return PurchaseOrderDocumentState{}, ErrPurchaseOrderDocumentNotFound
		}
		return PurchaseOrderDocumentState{}, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, uuid::text, org_id::text, purchase_order_id, version,
		       sha256, size_bytes, content_type, original_filename,
		       uploaded_by, uploaded_at, active, replaced_at, removed_at, removed_by
		FROM %s.purchase_order_documents
		WHERE purchase_order_id = $1 AND org_id = $2
		ORDER BY version DESC`, schema), purchaseOrderID, org.ID)
	if err != nil {
		return PurchaseOrderDocumentState{}, fmt.Errorf("load purchase order documents: %w", err)
	}
	defer rows.Close()
	state := PurchaseOrderDocumentState{Versions: make([]PurchaseOrderDocument, 0, 4)}
	for rows.Next() {
		document, err := scanPurchaseOrderDocument(rows, false)
		if err != nil {
			return PurchaseOrderDocumentState{}, err
		}
		state.Versions = append(state.Versions, document)
		if document.Active {
			active := document
			state.Active = &active
		}
	}
	if err := rows.Err(); err != nil {
		return PurchaseOrderDocumentState{}, fmt.Errorf("iterate purchase order documents: %w", err)
	}
	return state, nil
}

func (s *Store) GetActivePurchaseOrderDocument(ctx context.Context, purchaseOrderID int64) (PurchaseOrderDocument, error) {
	return s.getPurchaseOrderDocument(ctx, purchaseOrderID, 0)
}

func (s *Store) GetPurchaseOrderDocumentVersion(ctx context.Context, purchaseOrderID int64, version int32) (PurchaseOrderDocument, error) {
	if version < 1 {
		return PurchaseOrderDocument{}, fmt.Errorf("%w: document version must be positive", ErrPurchaseOrderDocumentInvalid)
	}
	return s.getPurchaseOrderDocument(ctx, purchaseOrderID, version)
}

func (s *Store) getPurchaseOrderDocument(ctx context.Context, purchaseOrderID int64, version int32) (PurchaseOrderDocument, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	if purchaseOrderID < 1 {
		return PurchaseOrderDocument{}, ErrPurchaseOrderDocumentNotFound
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	schema := s.configSchema()
	query := fmt.Sprintf(`
		SELECT d.id, d.uuid::text, d.org_id::text, d.purchase_order_id,
		       d.version, d.pdf_data, d.sha256, d.size_bytes, d.content_type,
		       d.original_filename, d.uploaded_by, d.uploaded_at, d.active,
		       d.replaced_at, d.removed_at, d.removed_by
		FROM %s.purchase_order_documents d
		JOIN %s.purchase_orders po ON po.id = d.purchase_order_id
		WHERE d.purchase_order_id = $1 AND po.org_id = $2 AND d.org_id = $2`, schema, schema)
	args := []any{purchaseOrderID, org.ID}
	if version == 0 {
		query += " AND d.active"
	} else {
		query += " AND d.version = $3"
		args = append(args, version)
	}
	document, err := scanPurchaseOrderDocument(pool.QueryRow(ctx, query, args...), true)
	if errors.Is(err, pgx.ErrNoRows) {
		return PurchaseOrderDocument{}, ErrPurchaseOrderDocumentNotFound
	}
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	return document, nil
}

func (s *Store) RemovePurchaseOrderDocument(ctx context.Context, input PurchaseOrderDocumentRemoval) (PurchaseOrderDocument, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	if input.PurchaseOrderID < 1 {
		return PurchaseOrderDocument{}, ErrPurchaseOrderDocumentNotFound
	}
	if !input.Confirmed {
		return PurchaseOrderDocument{}, ErrPurchaseOrderDocumentRemovalNotConfirmed
	}
	if input.RemovedBy < 1 {
		return PurchaseOrderDocument{}, fmt.Errorf("%w: the actor is required", ErrPurchaseOrderDocumentInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderDocument{}, err
	}
	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("begin purchase order document removal: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := lockPurchaseOrderForDocument(ctx, tx, schema, org.ID, input.PurchaseOrderID); err != nil {
		if errors.Is(err, ErrPurchaseOrderNotFound) {
			return PurchaseOrderDocument{}, ErrPurchaseOrderDocumentNotFound
		}
		return PurchaseOrderDocument{}, err
	}
	document, err := scanPurchaseOrderDocument(tx.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_order_documents
		SET active = FALSE, removed_at = NOW(), removed_by = $2
		WHERE purchase_order_id = $1 AND org_id = $3 AND active
		RETURNING id, uuid::text, org_id::text, purchase_order_id, version,
		          sha256, size_bytes, content_type, original_filename,
		          uploaded_by, uploaded_at, active, replaced_at, removed_at, removed_by`, schema),
		input.PurchaseOrderID, input.RemovedBy, org.ID), false)
	if errors.Is(err, pgx.ErrNoRows) {
		return PurchaseOrderDocument{}, ErrPurchaseOrderDocumentNotFound
	}
	if err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("remove purchase order document: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrderDocument{}, fmt.Errorf("commit purchase order document removal: %w", err)
	}
	return document, nil
}

func lockPurchaseOrderForDocument(ctx context.Context, tx pgx.Tx, schema, orgID string, purchaseOrderID int64) error {
	var id int64
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.purchase_orders
		WHERE id = $1 AND org_id = $2
		FOR UPDATE`, schema), purchaseOrderID, orgID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrPurchaseOrderNotFound
	}
	if err != nil {
		return fmt.Errorf("lock purchase order %d for its document: %w", purchaseOrderID, err)
	}
	return nil
}

func requirePurchaseOrderInOrg(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, purchaseOrderID int64) error {
	var id int64
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.purchase_orders WHERE id = $1 AND org_id = $2`, schema),
		purchaseOrderID, orgID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrPurchaseOrderNotFound
	}
	if err != nil {
		return fmt.Errorf("check purchase order %d: %w", purchaseOrderID, err)
	}
	return nil
}

func scanPurchaseOrderDocument(row pgx.Row, withData bool) (PurchaseOrderDocument, error) {
	var document PurchaseOrderDocument
	var replacedAt, removedAt pgtype.Timestamptz
	var removedBy pgtype.Int8
	destinations := []any{
		&document.ID, &document.UUID, &document.OrgID, &document.PurchaseOrderID,
		&document.Version,
	}
	if withData {
		destinations = append(destinations, &document.Data)
	}
	destinations = append(destinations,
		&document.SHA256, &document.SizeBytes, &document.ContentType,
		&document.OriginalFilename, &document.UploadedBy, &document.UploadedAt,
		&document.Active, &replacedAt, &removedAt, &removedBy)
	if err := row.Scan(destinations...); err != nil {
		return PurchaseOrderDocument{}, err
	}
	if replacedAt.Valid {
		value := replacedAt.Time
		document.ReplacedAt = &value
	}
	if removedAt.Valid {
		value := removedAt.Time
		document.RemovedAt = &value
	}
	if removedBy.Valid {
		value := removedBy.Int64
		document.RemovedBy = &value
	}
	return document, nil
}

func cleanPurchaseOrderDocumentFilename(raw string) string {
	normalized := strings.ReplaceAll(strings.TrimSpace(raw), "\\", "/")
	name := path.Base(normalized)
	if name == "." || name == "/" || name == ".." {
		name = ""
	}
	var builder strings.Builder
	count := 0
	for _, character := range name {
		if character < 0x20 || character == 0x7f {
			continue
		}
		if count >= 255 {
			break
		}
		builder.WriteRune(character)
		count++
	}
	cleaned := strings.TrimSpace(builder.String())
	if cleaned == "" || cleaned == "." || cleaned == ".." {
		return "customer-po.pdf"
	}
	return cleaned
}
