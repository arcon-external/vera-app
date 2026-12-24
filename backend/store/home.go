package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Issue #741 phase 2: the staff home month summary. It is a small
// requireSession-only read: no supplier cost, margin or report figure enters
// its shape, so staff can load their month card without touching an admin
// endpoint.

// ErrHomeMonthInvalid reports a requested month that is not a strict YYYY-MM
// calendar month. The HTTP handler maps it to 400 invalid_month.
var ErrHomeMonthInvalid = errors.New("home month is invalid")

// HomeSummary is one month of quotation and purchase-order activity at the
// company's Asia/Jakarta calendar. QuotedAmountMinor sums the IDR revisions'
// sell grand after discount (excluding PPN); the other counts span currencies.
// QuotationsPerDay holds elapsed days only: all days for a past month, today's
// day number for the current month, and none for a future month.
type HomeSummary struct {
	Month                  string
	AsOf                   time.Time
	Currency               string
	QuotationsIssued       int
	QuotationsRevised      int
	QuotedAmountMinor      int64
	QuotationsPerDay       []int
	PurchaseOrdersReceived int
}

// ParseHomeMonth normalizes an explicit YYYY-MM month or, when raw is empty,
// takes the current month in the company's Asia/Jakarta calendar at now. The
// format is strict: single-digit months, extra separators and surrounding
// whitespace are invalid rather than guessed.
func ParseHomeMonth(raw string, now time.Time) (int, time.Month, error) {
	if raw == "" {
		local := now.In(companyLocation)
		return local.Year(), local.Month(), nil
	}
	if len(raw) != 7 || raw[4] != '-' {
		return 0, 0, fmt.Errorf("%w: %q", ErrHomeMonthInvalid, raw)
	}
	for _, index := range []int{0, 1, 2, 3, 5, 6} {
		if raw[index] < '0' || raw[index] > '9' {
			return 0, 0, fmt.Errorf("%w: %q", ErrHomeMonthInvalid, raw)
		}
	}
	year := int(raw[0]-'0')*1000 + int(raw[1]-'0')*100 +
		int(raw[2]-'0')*10 + int(raw[3]-'0')
	monthNumber := int(raw[5]-'0')*10 + int(raw[6]-'0')
	if year < 1 || monthNumber < 1 || monthNumber > 12 {
		return 0, 0, fmt.Errorf("%w: %q", ErrHomeMonthInvalid, raw)
	}
	return year, time.Month(monthNumber), nil
}

// GetHomeSummary reads one month's home summary. month is YYYY-MM, or empty
// for the current Asia/Jakarta month at now. now is the caller's clock so the
// asOf timestamp and the elapsed-day slice share one instant.
func (s *Store) GetHomeSummary(ctx context.Context, month string, now time.Time) (HomeSummary, error) {
	year, monthNumber, err := ParseHomeMonth(month, now)
	if err != nil {
		return HomeSummary{}, err
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return HomeSummary{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return HomeSummary{}, err
	}
	monthStart := time.Date(year, monthNumber, 1, 0, 0, 0, 0, companyLocation)
	monthEnd := monthStart.AddDate(0, 1, 0)
	summary := HomeSummary{
		Month:    fmt.Sprintf("%04d-%02d", year, int(monthNumber)),
		AsOf:     now.In(companyLocation).Truncate(time.Second),
		Currency: "IDR",
	}

	tx, err := pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return HomeSummary{}, fmt.Errorf("begin home summary read: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	schema := s.configSchema()
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*) FILTER (WHERE r.revision_number = 0),
		       COUNT(*) FILTER (WHERE r.revision_number > 0),
		       COALESCE(SUM(t.marginalized_grand_total)
		           FILTER (WHERE r.currency = 'IDR'), 0)::bigint
		FROM %s.quotation_revisions r
		LEFT JOIN %s.quotation_revision_totals t ON t.revision_id = r.id
		WHERE r.created_at >= $1 AND r.created_at < $2`,
		schema, schema), monthStart, monthEnd).Scan(
		&summary.QuotationsIssued,
		&summary.QuotationsRevised,
		&summary.QuotedAmountMinor,
	); err != nil {
		return HomeSummary{}, fmt.Errorf("read home summary quotation totals: %w", err)
	}

	rows, err := tx.Query(ctx, fmt.Sprintf(`
		SELECT (r.created_at AT TIME ZONE 'Asia/Jakarta')::date, COUNT(*)
		FROM %s.quotation_revisions r
		WHERE r.created_at >= $1 AND r.created_at < $2
		GROUP BY 1`, schema), monthStart, monthEnd)
	if err != nil {
		return HomeSummary{}, fmt.Errorf("read home summary daily revisions: %w", err)
	}
	dailyCounts := make(map[int]int, 31)
	for rows.Next() {
		var day time.Time
		var count int
		if err := rows.Scan(&day, &count); err != nil {
			rows.Close()
			return HomeSummary{}, fmt.Errorf("scan home summary daily revision: %w", err)
		}
		dailyCounts[day.Day()] = count
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return HomeSummary{}, fmt.Errorf("iterate home summary daily revisions: %w", err)
	}
	rows.Close()

	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT COUNT(*)
		FROM %s.purchase_orders po
		WHERE po.org_id = $1
		  AND po.state = 'saved'
		  AND po.received_date >= $2::date
		  AND po.received_date < $3::date`, schema),
		org.ID, monthStart.Format(time.DateOnly), monthEnd.Format(time.DateOnly)).Scan(
		&summary.PurchaseOrdersReceived); err != nil {
		return HomeSummary{}, fmt.Errorf("read home summary purchase orders: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return HomeSummary{}, fmt.Errorf("commit home summary read: %w", err)
	}

	today := companyToday(now)
	currentYear, currentMonth := today.Year(), int(today.Month())
	elapsed := 0
	switch {
	case year == currentYear && int(monthNumber) == currentMonth:
		elapsed = today.Day()
	case year < currentYear || (year == currentYear && int(monthNumber) < currentMonth):
		elapsed = monthEnd.AddDate(0, 0, -1).Day()
	}
	summary.QuotationsPerDay = make([]int, elapsed)
	for day, count := range dailyCounts {
		if day >= 1 && day <= elapsed {
			summary.QuotationsPerDay[day-1] = count
		}
	}
	return summary, nil
}
