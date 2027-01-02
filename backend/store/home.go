package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

var ErrHomeMonthInvalid = errors.New("home month is invalid")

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

	schema := s.configSchema()
	var dailyRaw []byte
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		WITH month_revs AS (
			SELECT r.revision_number, r.created_at, r.currency,
			       t.marginalized_grand_total
			FROM %[1]s.quotation_revisions r
			JOIN %[1]s.quotations q ON q.id = r.quotation_id AND q.org_id = $3
			LEFT JOIN %[1]s.quotation_revision_totals t
			  ON t.revision_id = r.id AND t.org_id = $3
			WHERE r.org_id = $3 AND r.created_at >= $1 AND r.created_at < $2
		),
		daily AS (
			SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS day,
			       COUNT(*) AS count
			FROM month_revs
			GROUP BY 1
		)
		SELECT
			(SELECT COUNT(*) FILTER (WHERE revision_number = 0) FROM month_revs),
			(SELECT COUNT(*) FILTER (WHERE revision_number > 0) FROM month_revs),
			(SELECT COALESCE(SUM(marginalized_grand_total)
			                 FILTER (WHERE currency = 'IDR'), 0)::bigint
			 FROM month_revs),
			COALESCE((
				SELECT jsonb_agg(jsonb_build_object(
					'day', EXTRACT(DAY FROM day)::int,
					'count', count
				) ORDER BY day)
				FROM daily
			), '[]'::jsonb),
			(SELECT COUNT(*)
			 FROM %[1]s.purchase_orders po
			 WHERE po.org_id = $3
			   AND po.state = 'saved'
			   AND po.received_date >= $4::date
			   AND po.received_date < $5::date)`,
		schema),
		monthStart, monthEnd, org.ID,
		monthStart.Format(time.DateOnly), monthEnd.Format(time.DateOnly),
	).Scan(
		&summary.QuotationsIssued,
		&summary.QuotationsRevised,
		&summary.QuotedAmountMinor,
		&dailyRaw,
		&summary.PurchaseOrdersReceived,
	); err != nil {
		return HomeSummary{}, fmt.Errorf("read home summary: %w", err)
	}

	var dailyRows []struct {
		Day   int `json:"day"`
		Count int `json:"count"`
	}
	if err := json.Unmarshal(dailyRaw, &dailyRows); err != nil {
		return HomeSummary{}, fmt.Errorf("decode home summary daily revisions: %w", err)
	}
	dailyCounts := make(map[int]int, len(dailyRows))
	for _, row := range dailyRows {
		dailyCounts[row.Day] = row.Count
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
