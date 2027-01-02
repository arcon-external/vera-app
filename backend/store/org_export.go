package store

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

type ExportAsset struct {
	Path     string
	MimeType string
	Data     []byte
}

type OrganizationExport struct {
	Organization Organization
	Tables       map[string][]map[string]any
	Assets       []ExportAsset
}

type exportTableSpec struct {
	name    string
	orderBy string
	exclude []string
}

var organizationExportTables = []exportTableSpec{
	{name: "company_profile", orderBy: "id", exclude: []string{"logo_bytes"}},
	{name: "company_uom", orderBy: "id"},
	{name: "company_labels", orderBy: "key"},
	{name: "customers", orderBy: "id"},
	{name: "customer_addresses", orderBy: "id"},
	{name: "users", orderBy: "id", exclude: []string{"password_hash", "avatar"}},
	{name: "teams", orderBy: "id"},
	{name: "team_members", orderBy: "team_id, user_id"},
	{name: "approval_requests", orderBy: "id"},
	{name: "approval_reviews", orderBy: "id"},
	{name: "quotations", orderBy: "id"},
	{name: "quotation_revisions", orderBy: "id"},
	{name: "quotation_revision_items", orderBy: "id"},
	{name: "quotation_revision_sub_items", orderBy: "id"},
	{name: "quotation_revision_sub_sub_items", orderBy: "id"},
	{name: "quotation_revision_totals", orderBy: "revision_id"},
	{name: "quotation_documents", orderBy: "id", exclude: []string{"pdf_data"}},
	{name: "quotation_drafts", orderBy: "id"},
	{name: "quotation_closure_events", orderBy: "id"},
	{name: "quotation_superseded_verifications", orderBy: "short_id"},
	{name: "purchase_orders", orderBy: "id"},
	{name: "purchase_order_items", orderBy: "id"},
	{name: "purchase_order_allocations", orderBy: "id"},
	{name: "purchase_order_corrections", orderBy: "id"},
	{name: "purchase_order_correction_items", orderBy: "id"},
	{name: "purchase_order_correction_allocations", orderBy: "id"},
	{name: "purchase_order_correction_item_groups", orderBy: "id"},
	{name: "purchase_order_item_groups", orderBy: "id"},
	{name: "purchase_order_documents", orderBy: "id", exclude: []string{"pdf_data"}},
	{name: "purchase_order_source_repairs", orderBy: "correction_id"},
	{name: "purchase_order_source_repair_decisions", orderBy: "correction_id, key"},
	{name: "purchase_order_reconciliation_sessions", orderBy: "id"},
	{name: "purchase_order_reconciliation_items", orderBy: "id"},
	{name: "purchase_order_line_aliases", orderBy: "purchase_order_id, client_key"},
	{name: "deletion_requests", orderBy: "id"},
	{name: "deletion_audits", orderBy: "id"},
	{name: "email_change_requests", orderBy: "id"},
	{name: "sequence_counters", orderBy: "name"},
	{name: "auth_audit", orderBy: "id"},
}

func (s *Store) ExportOrganizationData(ctx context.Context) (OrganizationExport, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return OrganizationExport{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return OrganizationExport{}, err
	}
	export := OrganizationExport{
		Organization: org,
		Tables:       make(map[string][]map[string]any, len(organizationExportTables)),
		Assets:       []ExportAsset{},
	}
	for _, spec := range organizationExportTables {
		rows, err := s.exportOrganizationTable(ctx, pool, org.ID, spec)
		if err != nil {
			return OrganizationExport{}, err
		}
		export.Tables[spec.name] = rows
	}
	logoAssets, err := s.exportCompanyLogoAssets(ctx, pool, org.ID)
	if err != nil {
		return OrganizationExport{}, err
	}
	quotationAssets, err := s.exportQuotationDocumentAssets(ctx, pool, org.ID)
	if err != nil {
		return OrganizationExport{}, err
	}
	purchaseOrderAssets, err := s.exportPurchaseOrderDocumentAssets(ctx, pool, org.ID)
	if err != nil {
		return OrganizationExport{}, err
	}
	export.Assets = append(export.Assets, logoAssets...)
	export.Assets = append(export.Assets, quotationAssets...)
	export.Assets = append(export.Assets, purchaseOrderAssets...)
	sort.Slice(export.Assets, func(i, j int) bool {
		return export.Assets[i].Path < export.Assets[j].Path
	})
	return export, nil
}

func (s *Store) exportOrganizationTable(
	ctx context.Context,
	pool *pgxpool.Pool,
	orgID string,
	spec exportTableSpec,
) ([]map[string]any, error) {
	rows := []map[string]any{}
	expression := "to_jsonb(t)"
	args := []any{orgID}
	if len(spec.exclude) > 0 {
		expression = "(to_jsonb(t) - $2::text[])"
		args = append(args, spec.exclude)
	}
	query := fmt.Sprintf(
		"SELECT %s::text FROM %s.%s t WHERE t.org_id = $1 ORDER BY %s",
		expression, s.configSchema(), quoteIdentifier(spec.name), spec.orderBy)
	pgRows, err := pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("export %s: %w", spec.name, err)
	}
	defer pgRows.Close()
	for pgRows.Next() {
		var raw string
		if err := pgRows.Scan(&raw); err != nil {
			return nil, fmt.Errorf("scan export %s: %w", spec.name, err)
		}
		var row map[string]any
		decoder := json.NewDecoder(strings.NewReader(raw))
		decoder.UseNumber()
		if err := decoder.Decode(&row); err != nil {
			return nil, fmt.Errorf("decode export %s: %w", spec.name, err)
		}
		rows = append(rows, row)
	}
	if err := pgRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate export %s: %w", spec.name, err)
	}
	return rows, nil
}

func (s *Store) exportCompanyLogoAssets(
	ctx context.Context,
	pool *pgxpool.Pool,
	orgID string,
) ([]ExportAsset, error) {
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT logo_bytes, logo_mime
		FROM %s.company_profile
		WHERE org_id = $1 AND logo_bytes IS NOT NULL AND octet_length(logo_bytes) > 0
		ORDER BY id`, s.configSchema()), orgID)
	if err != nil {
		return nil, fmt.Errorf("export company logo assets: %w", err)
	}
	defer rows.Close()
	assets := []ExportAsset{}
	for rows.Next() {
		var data []byte
		var mimeType string
		if err := rows.Scan(&data, &mimeType); err != nil {
			return nil, fmt.Errorf("scan company logo asset: %w", err)
		}
		assets = append(assets, ExportAsset{
			Path:     "assets/company-logo." + exportAssetExtension(mimeType),
			MimeType: mimeType,
			Data:     data,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate company logo assets: %w", err)
	}
	return assets, nil
}

func (s *Store) exportQuotationDocumentAssets(
	ctx context.Context,
	pool *pgxpool.Pool,
	orgID string,
) ([]ExportAsset, error) {
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, pdf_data
		FROM %s.quotation_documents
		WHERE org_id = $1 AND pdf_data IS NOT NULL AND octet_length(pdf_data) > 0
		ORDER BY id`, s.configSchema()), orgID)
	if err != nil {
		return nil, fmt.Errorf("export quotation document assets: %w", err)
	}
	defer rows.Close()
	assets := []ExportAsset{}
	for rows.Next() {
		var id int64
		var data []byte
		if err := rows.Scan(&id, &data); err != nil {
			return nil, fmt.Errorf("scan quotation document asset: %w", err)
		}
		assets = append(assets, ExportAsset{
			Path:     fmt.Sprintf("assets/quotations/%d.pdf", id),
			MimeType: "application/pdf",
			Data:     data,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate quotation document assets: %w", err)
	}
	return assets, nil
}

func (s *Store) exportPurchaseOrderDocumentAssets(
	ctx context.Context,
	pool *pgxpool.Pool,
	orgID string,
) ([]ExportAsset, error) {
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, version, pdf_data, content_type
		FROM %s.purchase_order_documents
		WHERE org_id = $1 AND pdf_data IS NOT NULL AND octet_length(pdf_data) > 0
		ORDER BY id`, s.configSchema()), orgID)
	if err != nil {
		return nil, fmt.Errorf("export purchase order document assets: %w", err)
	}
	defer rows.Close()
	assets := []ExportAsset{}
	for rows.Next() {
		var id int64
		var version int32
		var data []byte
		var mimeType string
		if err := rows.Scan(&id, &version, &data, &mimeType); err != nil {
			return nil, fmt.Errorf("scan purchase order document asset: %w", err)
		}
		assets = append(assets, ExportAsset{
			Path: fmt.Sprintf(
				"assets/purchase-orders/%d-v%d.%s", id, version, exportAssetExtension(mimeType)),
			MimeType: mimeType,
			Data:     data,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order document assets: %w", err)
	}
	return assets, nil
}

func exportAssetExtension(mimeType string) string {
	normalized := strings.ToLower(strings.TrimSpace(strings.SplitN(mimeType, ";", 2)[0]))
	switch normalized {
	case "image/png":
		return "png"
	case "image/jpeg":
		return "jpg"
	case "image/gif":
		return "gif"
	case "image/webp":
		return "webp"
	case "application/pdf":
		return "pdf"
	case "text/plain":
		return "txt"
	case "application/json":
		return "json"
	default:
		return "bin"
	}
}
