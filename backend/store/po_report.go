package store

import (
	"context"
	"encoding/json"
	"fmt"
	"math/big"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/poreport"
)

type PurchaseOrderReportSnapshot struct {
	AsOf                          time.Time
	Totals                        poreport.Metrics
	Pipeline                      poreport.PipelineSummary
	Variance                      poreport.VarianceSummary
	Periods                       []poreport.Period
	Categories                    []poreport.Category
	CategorySeries                []poreport.CategorySeries
	History                       []poreport.HistoryMonth
	HistoryOutOfRange             bool
	Daily                         []poreport.HistoryDay
	DailyOutOfRange               bool
	HistoryBasis                  poreport.ProjectionBasis
	AvailableCurrencies           []string
	HasUnassigned                 bool
	SourceMissingPoCount          int64
	LegacyAdjustmentPoCount       int64
	UnallocatedPoCount            int64
	LegacyFallbackPoCount         int64
	ExpiredUnclosedQuotationCount int64
}

var reportCategoryOrder = []string{
	poreport.CategoryFm,
	poreport.CategoryFab,
	poreport.CategorySupplyGeneral,
	poreport.CategoryOthers,
	poreport.CategoryUnassigned,
}

var reportCategoryLabels = map[string]string{
	poreport.CategoryFm:            "Facility Management",
	poreport.CategoryFab:           "Fabrication",
	poreport.CategorySupplyGeneral: "Goods Supply & General",
	poreport.CategoryOthers:        "Others",
	poreport.CategoryUnassigned:    "Unassigned",
}

func (s *Store) ReportPurchaseOrders(ctx context.Context, query poreport.Query, now time.Time) (PurchaseOrderReportSnapshot, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	query, err = poreport.NormalizeQuery(query)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	from, err := time.Parse(time.DateOnly, query.From)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("%w: from %q", poreport.ErrInvalid, query.From)
	}
	to, err := time.Parse(time.DateOnly, query.To)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("%w: to %q", poreport.ErrInvalid, query.To)
	}
	asOf := companyToday(now)
	historyTo := reportHistoryCutoff(to, asOf)

	tx, err := pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("begin purchase order report read: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var totalsRaw, periodsRaw, categoriesRaw, categoryPeriodsRaw, historyRaw, dailyRaw, currenciesRaw []byte
	var pipelineRaw []byte
	var hasUnassigned bool
	batch := &pgx.Batch{}
	batch.Queue(purchaseOrderReportSQL(s.configSchema()),
		org.ID,
		query.Currency,
		query.From,
		query.To,
		query.Category,
		historyTo.Format(time.DateOnly),
		query.Bucket,
		asOf.Format(time.DateOnly),
	)
	batch.Queue(purchaseOrderPipelineSQL(s.configSchema()),
		org.ID, query.Currency, asOf.Format(time.DateOnly))
	results := tx.SendBatch(ctx, batch)
	if err := results.QueryRow().Scan(
		&totalsRaw,
		&periodsRaw,
		&categoriesRaw,
		&categoryPeriodsRaw,
		&historyRaw,
		&dailyRaw,
		&currenciesRaw,
		&hasUnassigned,
	); err != nil {
		_ = results.Close()
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("read purchase order report: %w", err)
	}
	if err := results.QueryRow().Scan(&pipelineRaw); err != nil {
		_ = results.Close()
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("read purchase order pipeline and variance: %w", err)
	}
	if err := results.Close(); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("finish purchase order report read: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("commit purchase order report read: %w", err)
	}

	var totalsRow reportTotalsJSON
	if err := json.Unmarshal(totalsRaw, &totalsRow); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("decode purchase order report totals: %w", err)
	}
	amount, err := reportExactNumber(totalsRow.AmountMinor, "total amount")
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	costed, err := reportExactNumber(totalsRow.CostedMinor, "total costed amount")
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	capital, err := reportExactNumber(totalsRow.CapitalMinor, "total capital")
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	extra, err := reportExactNumber(totalsRow.ExtraExpenseMinor, "total extra expense")
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	totals, err := reportMetrics(totalsRow.PoCount, amount, costed, capital, extra)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("total metrics: %w", err)
	}
	if err := poreport.CheckExact(totalsRow.SourceMissingPoCount); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("source-missing count: %w", err)
	}
	if err := poreport.CheckExact(totalsRow.LegacyAdjustmentPoCount); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("legacy adjustment count: %w", err)
	}
	if err := poreport.CheckExact(totalsRow.UnallocatedPoCount); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("unallocated purchase order count: %w", err)
	}
	if err := poreport.CheckExact(totalsRow.LegacyFallbackPoCount); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("legacy fallback purchase order count: %w", err)
	}
	if err := poreport.CheckExact(totalsRow.ExpiredUnclosedQuotationCount); err != nil {
		return PurchaseOrderReportSnapshot{}, fmt.Errorf("expired unclosed quotation count: %w", err)
	}
	pipeline, variance, err := reportPipelineAndVariance(pipelineRaw)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}

	periods, err := reportPeriods(periodsRaw, from, to, asOf, query.Bucket)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	categories, err := reportCategories(categoriesRaw, query.Category)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	series, err := reportCategorySeries(categoryPeriodsRaw, periods, query.Category, categories)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	history, err := reportHistory(historyRaw, historyTo, asOf)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	daily, err := reportDaily(dailyRaw, asOf)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}
	currencies, err := reportCurrencies(currenciesRaw, query.Currency)
	if err != nil {
		return PurchaseOrderReportSnapshot{}, err
	}

	return PurchaseOrderReportSnapshot{
		AsOf:                          asOf,
		Totals:                        totals,
		Pipeline:                      pipeline,
		Variance:                      variance,
		Periods:                       periods,
		Categories:                    categories,
		CategorySeries:                series,
		History:                       history.months,
		HistoryOutOfRange:             history.outOfRange,
		HistoryBasis:                  history.basis,
		Daily:                         daily.days,
		DailyOutOfRange:               daily.outOfRange,
		AvailableCurrencies:           currencies,
		HasUnassigned:                 hasUnassigned,
		SourceMissingPoCount:          totalsRow.SourceMissingPoCount,
		LegacyAdjustmentPoCount:       totalsRow.LegacyAdjustmentPoCount,
		UnallocatedPoCount:            totalsRow.UnallocatedPoCount,
		LegacyFallbackPoCount:         totalsRow.LegacyFallbackPoCount,
		ExpiredUnclosedQuotationCount: totalsRow.ExpiredUnclosedQuotationCount,
	}, nil
}

type reportTotalsJSON struct {
	PoCount                       int64       `json:"poCount"`
	AmountMinor                   json.Number `json:"amountMinor"`
	CostedMinor                   json.Number `json:"costedMinor"`
	ExtraExpenseMinor             json.Number `json:"extraExpenseMinor"`
	CapitalMinor                  json.Number `json:"capitalMinor"`
	SourceMissingPoCount          int64       `json:"sourceMissingPoCount"`
	LegacyAdjustmentPoCount       int64       `json:"legacyAdjustmentPoCount"`
	UnallocatedPoCount            int64       `json:"unallocatedPoCount"`
	LegacyFallbackPoCount         int64       `json:"legacyFallbackPoCount"`
	ExpiredUnclosedQuotationCount int64       `json:"expiredUnclosedQuotationCount"`
}

type reportBucketJSON struct {
	PeriodStart       string      `json:"periodStart"`
	PoCount           int64       `json:"poCount"`
	AmountMinor       json.Number `json:"amountMinor"`
	CostedMinor       json.Number `json:"costedMinor"`
	ExtraExpenseMinor json.Number `json:"extraExpenseMinor"`
	CapitalMinor      json.Number `json:"capitalMinor"`
}

type reportCategoryJSON struct {
	BusinessCategory  string      `json:"businessCategory"`
	PoCount           int64       `json:"poCount"`
	AmountMinor       json.Number `json:"amountMinor"`
	CostedMinor       json.Number `json:"costedMinor"`
	ExtraExpenseMinor json.Number `json:"extraExpenseMinor"`
	CapitalMinor      json.Number `json:"capitalMinor"`
}

type reportCategoryPeriodJSON struct {
	PeriodStart      string      `json:"periodStart"`
	BusinessCategory string      `json:"businessCategory"`
	MarginMinor      json.Number `json:"marginMinor"`
	CapitalMinor     json.Number `json:"capitalMinor"`
}

type reportHistoryJSON struct {
	MonthStart        string      `json:"monthStart"`
	PoCount           int64       `json:"poCount"`
	AmountMinor       json.Number `json:"amountMinor"`
	CostedMinor       json.Number `json:"costedMinor"`
	ExtraExpenseMinor json.Number `json:"extraExpenseMinor"`
	CapitalMinor      json.Number `json:"capitalMinor"`
}

func reportExactNumber(value json.Number, field string) (int64, error) {
	if value == "" {
		return 0, fmt.Errorf("%w: %s is missing", poreport.ErrValueOutOfRange, field)
	}
	rational, ok := new(big.Rat).SetString(value.String())
	if !ok || !rational.IsInt() {
		return 0, fmt.Errorf("%w: %s = %s is not an integer",
			poreport.ErrValueOutOfRange, field, value)
	}
	if !rational.Num().IsInt64() {
		return 0, fmt.Errorf("%w: %s = %s does not fit an int64",
			poreport.ErrValueOutOfRange, field, value)
	}
	result := rational.Num().Int64()
	if err := poreport.CheckExact(result); err != nil {
		return 0, fmt.Errorf("%s: %w", field, err)
	}
	return result, nil
}

func reportExactBigInt(value *big.Int, field string) (int64, error) {
	if !value.IsInt64() {
		return 0, fmt.Errorf("%w: %s = %s does not fit an int64",
			poreport.ErrValueOutOfRange, field, value)
	}
	result := value.Int64()
	if err := poreport.CheckExact(result); err != nil {
		return 0, fmt.Errorf("%s: %w", field, err)
	}
	return result, nil
}

func reportOptionalExact(value json.Number, field string) (int64, error) {
	if value == "" {
		return 0, nil
	}
	return reportExactNumber(value, field)
}

func reportMetrics(poCount, amount, costed, capital, extra int64) (poreport.Metrics, error) {
	for name, value := range map[string]int64{
		"po count":      poCount,
		"amount":        amount,
		"costed":        costed,
		"capital":       capital,
		"extra expense": extra,
	} {
		if err := poreport.CheckExact(value); err != nil {
			return poreport.Metrics{}, fmt.Errorf("%s: %w", name, err)
		}
	}
	margin := costed - capital
	uncosted := amount - costed - extra
	if err := poreport.CheckExact(margin); err != nil {
		return poreport.Metrics{}, fmt.Errorf("margin: %w", err)
	}
	if err := poreport.CheckExact(uncosted); err != nil {
		return poreport.Metrics{}, fmt.Errorf("uncosted: %w", err)
	}
	marginBps, err := poreport.RatioBps(margin, capital)
	if err != nil {
		return poreport.Metrics{}, fmt.Errorf("margin percentage: %w", err)
	}
	coverageBps, err := poreport.RatioBps(costed, amount-extra)
	if err != nil {
		return poreport.Metrics{}, fmt.Errorf("coverage percentage: %w", err)
	}
	return poreport.Metrics{
		PoCount:           poCount,
		AmountMinor:       amount,
		CostedMinor:       costed,
		UncostedMinor:     uncosted,
		ExtraExpenseMinor: extra,
		CapitalMinor:      capital,
		MarginMinor:       margin,
		MarginBps:         marginBps,
		CoverageBps:       coverageBps,
	}, nil
}

func reportPeriods(raw []byte, from, to, asOf time.Time, bucket string) ([]poreport.Period, error) {
	var rows []reportBucketJSON
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, fmt.Errorf("decode purchase order report periods: %w", err)
	}
	byStart := make(map[string]reportBucketJSON, len(rows))
	for _, row := range rows {
		byStart[row.PeriodStart] = row
	}

	starts := reportPeriodStarts(from, to, bucket)
	periods := make([]poreport.Period, 0, len(starts))
	for _, start := range starts {
		end := reportNextPeriod(start, bucket)
		row := byStart[start.Format(time.DateOnly)]
		amount, err := reportOptionalExact(row.AmountMinor, "period "+start.Format(time.DateOnly)+" amount")
		if err != nil {
			return nil, err
		}
		costed, err := reportOptionalExact(row.CostedMinor, "period "+start.Format(time.DateOnly)+" costed amount")
		if err != nil {
			return nil, err
		}
		capital, err := reportOptionalExact(row.CapitalMinor, "period "+start.Format(time.DateOnly)+" capital")
		if err != nil {
			return nil, err
		}
		extra, err := reportOptionalExact(row.ExtraExpenseMinor, "period "+start.Format(time.DateOnly)+" extra expense")
		if err != nil {
			return nil, err
		}
		metrics, err := reportMetrics(row.PoCount, amount, costed, capital, extra)
		if err != nil {
			return nil, fmt.Errorf("period %s: %w", start.Format(time.DateOnly), err)
		}
		periods = append(periods, poreport.Period{
			PeriodStart: start.Format(time.DateOnly),
			Partial:     start.Before(from) || to.Before(end),
			InProgress:  !asOf.Before(start) && asOf.Before(end),
			Metrics:     metrics,
		})
	}
	return periods, nil
}

func reportCategories(raw []byte, filter string) ([]poreport.Category, error) {
	var rows []reportCategoryJSON
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, fmt.Errorf("decode purchase order report categories: %w", err)
	}
	byCode := make(map[string]reportCategoryJSON, len(rows))
	for _, row := range rows {
		byCode[row.BusinessCategory] = row
	}

	order := reportCategoryOrder
	if filter != poreport.CategoryAll {
		order = []string{filter}
	}
	categories := make([]poreport.Category, 0, len(order))
	for _, code := range order {
		row := byCode[code]
		amount, err := reportOptionalExact(row.AmountMinor, "category "+code+" amount")
		if err != nil {
			return nil, err
		}
		costed, err := reportOptionalExact(row.CostedMinor, "category "+code+" costed amount")
		if err != nil {
			return nil, err
		}
		capital, err := reportOptionalExact(row.CapitalMinor, "category "+code+" capital")
		if err != nil {
			return nil, err
		}
		extra, err := reportOptionalExact(row.ExtraExpenseMinor, "category "+code+" extra expense")
		if err != nil {
			return nil, err
		}
		metrics, err := reportMetrics(row.PoCount, amount, costed, capital, extra)
		if err != nil {
			return nil, fmt.Errorf("category %s: %w", code, err)
		}
		categories = append(categories, poreport.Category{
			BusinessCategory: code,
			Label:            reportCategoryLabels[code],
			Metrics:          metrics,
		})
	}
	return categories, nil
}

func reportCategorySeries(raw []byte, periods []poreport.Period, filter string, categories []poreport.Category) ([]poreport.CategorySeries, error) {
	if filter != poreport.CategoryAll {
		return []poreport.CategorySeries{}, nil
	}
	var rows []reportCategoryPeriodJSON
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, fmt.Errorf("decode purchase order report category series: %w", err)
	}
	type pair struct {
		margin  int64
		capital int64
	}
	byCategory := make(map[string]map[string]pair, len(categories))
	for _, row := range rows {
		margin, err := reportExactNumber(row.MarginMinor, "category series "+row.BusinessCategory+" margin")
		if err != nil {
			return nil, err
		}
		capital, err := reportExactNumber(row.CapitalMinor, "category series "+row.BusinessCategory+" capital")
		if err != nil {
			return nil, err
		}
		if byCategory[row.BusinessCategory] == nil {
			byCategory[row.BusinessCategory] = make(map[string]pair)
		}
		byCategory[row.BusinessCategory][row.PeriodStart] = pair{margin: margin, capital: capital}
	}

	periodStarts := make([]string, 0, len(periods))
	for _, period := range periods {
		periodStarts = append(periodStarts, period.PeriodStart)
	}
	series := make([]poreport.CategorySeries, 0, len(categories))
	for _, category := range categories {
		values := make([]*int64, 0, len(periodStarts))
		present := false
		for _, start := range periodStarts {
			entry := byCategory[category.BusinessCategory][start]
			bps, err := poreport.RatioBps(entry.margin, entry.capital)
			if err != nil {
				return nil, fmt.Errorf("category series %s at %s: %w", category.BusinessCategory, start, err)
			}
			if bps != nil {
				present = true
			}
			values = append(values, bps)
		}
		if !present {
			continue
		}
		series = append(series, poreport.CategorySeries{
			BusinessCategory: category.BusinessCategory,
			MarginBps:        values,
		})
	}
	return series, nil
}

type reportHistorySample struct {
	months     []poreport.HistoryMonth
	basis      poreport.ProjectionBasis
	outOfRange bool
}

func reportHistory(raw []byte, historyTo, asOf time.Time) (reportHistorySample, error) {
	var rows []reportHistoryJSON
	if err := json.Unmarshal(raw, &rows); err != nil {
		return reportHistorySample{}, fmt.Errorf("decode purchase order report history: %w", err)
	}
	if len(rows) == 0 {
		return reportHistorySample{months: []poreport.HistoryMonth{}}, nil
	}
	byMonth := make(map[string]reportHistoryJSON, len(rows))
	first := rows[0].MonthStart
	count := new(big.Int)
	for _, row := range rows {
		byMonth[row.MonthStart] = row
		if row.MonthStart < first {
			first = row.MonthStart
		}
		count.Add(count, big.NewInt(row.PoCount))
	}
	start, err := time.Parse(time.DateOnly, first)
	if err != nil {
		return reportHistorySample{}, fmt.Errorf("%w: history month %q", poreport.ErrValueOutOfRange, first)
	}
	last := historyTo.AddDate(0, -1, 0)
	if start.After(last) {
		return reportHistorySample{months: []poreport.HistoryMonth{}}, nil
	}

	basis := poreport.ProjectionBasis{
		HistoryFrom: first,
		HistoryTo:   historyTo.Format(time.DateOnly),
		AsOf:        asOf.Format(time.DateOnly),
	}
	for month := start; !month.After(last); month = month.AddDate(0, 1, 0) {
		basis.CompleteMonths++
	}
	if count.IsInt64() {
		if err := poreport.CheckExact(count.Int64()); err == nil {
			basis.PoCount = count.Int64()
		} else {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
	} else {
		return reportHistorySample{basis: basis, outOfRange: true}, nil
	}

	history := make([]poreport.HistoryMonth, 0, basis.CompleteMonths)
	for month := start; !month.After(last); month = month.AddDate(0, 1, 0) {
		key := month.Format(time.DateOnly)
		row := byMonth[key]
		if err := poreport.CheckExact(row.PoCount); err != nil {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
		amount, err := reportOptionalExact(row.AmountMinor, "history "+key+" amount")
		if err != nil {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
		costed, err := reportOptionalExact(row.CostedMinor, "history "+key+" costed amount")
		if err != nil {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
		capital, err := reportOptionalExact(row.CapitalMinor, "history "+key+" capital")
		if err != nil {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
		extra, err := reportOptionalExact(row.ExtraExpenseMinor, "history "+key+" extra expense")
		if err != nil {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
		uncosted, err := reportExactBigInt(
			new(big.Int).Sub(
				new(big.Int).Sub(big.NewInt(amount), big.NewInt(costed)),
				big.NewInt(extra)),
			"history "+key+" uncosted amount")
		if err != nil {
			return reportHistorySample{basis: basis, outOfRange: true}, nil
		}
		history = append(history, poreport.HistoryMonth{
			MonthStart: key,
			Metrics: poreport.Metrics{
				PoCount:           row.PoCount,
				AmountMinor:       amount,
				CostedMinor:       costed,
				UncostedMinor:     uncosted,
				ExtraExpenseMinor: extra,
				CapitalMinor:      capital,
			},
		})
	}
	return reportHistorySample{months: history, basis: basis}, nil
}

type reportDailySample struct {
	days       []poreport.HistoryDay
	outOfRange bool
}

type reportDailyJSON struct {
	Date              string      `json:"date"`
	PoCount           int64       `json:"poCount"`
	AmountMinor       json.Number `json:"amountMinor"`
	CostedMinor       json.Number `json:"costedMinor"`
	ExtraExpenseMinor json.Number `json:"extraExpenseMinor"`
	CapitalMinor      json.Number `json:"capitalMinor"`
}

func reportDaily(raw []byte, asOf time.Time) (reportDailySample, error) {
	var rows []reportDailyJSON
	if err := json.Unmarshal(raw, &rows); err != nil {
		return reportDailySample{}, fmt.Errorf("decode purchase order report daily history: %w", err)
	}
	if len(rows) == 0 {
		return reportDailySample{days: []poreport.HistoryDay{}}, nil
	}
	sort.Slice(rows, func(left, right int) bool { return rows[left].Date < rows[right].Date })
	asOfKey := asOf.Format(time.DateOnly)
	monthStart := time.Date(asOf.Year(), asOf.Month(), 1, 0, 0, 0, 0, time.UTC)
	days := make([]poreport.HistoryDay, 0, len(rows))
	for _, row := range rows {
		date, err := time.Parse(time.DateOnly, row.Date)
		if err != nil || date.Format(time.DateOnly) != row.Date {
			return reportDailySample{outOfRange: true}, nil
		}
		if date.Before(monthStart) || date.After(asOf) || row.Date > asOfKey {
			continue
		}
		if err := poreport.CheckExact(row.PoCount); err != nil {
			return reportDailySample{outOfRange: true}, nil
		}
		amount, err := reportExactNumber(row.AmountMinor, "daily "+row.Date+" amount")
		if err != nil {
			return reportDailySample{outOfRange: true}, nil
		}
		costed, err := reportExactNumber(row.CostedMinor, "daily "+row.Date+" costed amount")
		if err != nil {
			return reportDailySample{outOfRange: true}, nil
		}
		capital, err := reportExactNumber(row.CapitalMinor, "daily "+row.Date+" capital")
		if err != nil {
			return reportDailySample{outOfRange: true}, nil
		}
		extra, err := reportExactNumber(row.ExtraExpenseMinor, "daily "+row.Date+" extra expense")
		if err != nil {
			return reportDailySample{outOfRange: true}, nil
		}
		uncosted, err := reportExactBigInt(
			new(big.Int).Sub(
				new(big.Int).Sub(big.NewInt(amount), big.NewInt(costed)),
				big.NewInt(extra)),
			"daily "+row.Date+" uncosted amount")
		if err != nil {
			return reportDailySample{outOfRange: true}, nil
		}
		days = append(days, poreport.HistoryDay{
			Date: row.Date,
			Metrics: poreport.Metrics{
				PoCount:           row.PoCount,
				AmountMinor:       amount,
				CostedMinor:       costed,
				UncostedMinor:     uncosted,
				ExtraExpenseMinor: extra,
				CapitalMinor:      capital,
			},
		})
	}
	return reportDailySample{days: days}, nil
}

func reportCurrencies(raw []byte, selected string) ([]string, error) {
	var currencies []string
	if err := json.Unmarshal(raw, &currencies); err != nil {
		return nil, fmt.Errorf("decode purchase order report currencies: %w", err)
	}
	present := false
	for _, code := range currencies {
		if code == selected {
			present = true
			break
		}
	}
	if !present {
		currencies = append(currencies, selected)
	}
	sort.Strings(currencies)
	if currencies == nil {
		currencies = []string{}
	}
	return currencies, nil
}

func reportHistoryCutoff(to, asOf time.Time) time.Time {
	reportMonth := time.Date(to.Year(), to.Month(), 1, 0, 0, 0, 0, time.UTC)
	asOfMonth := time.Date(asOf.Year(), asOf.Month(), 1, 0, 0, 0, 0, time.UTC)
	if asOfMonth.Before(reportMonth) {
		return asOfMonth
	}
	return reportMonth
}

func reportPeriodStarts(from, to time.Time, bucket string) []time.Time {
	lastIncluded := to.AddDate(0, 0, -1)
	start := reportBucketStart(from, bucket)
	last := reportBucketStart(lastIncluded, bucket)
	starts := make([]time.Time, 0, 12)
	for current := start; !current.After(last); current = reportNextPeriod(current, bucket) {
		starts = append(starts, current)
	}
	return starts
}

func reportBucketStart(date time.Time, bucket string) time.Time {
	year, month, day := date.Year(), date.Month(), 1
	switch bucket {
	case poreport.BucketDay:
		day = date.Day()
	case poreport.BucketYear:
		month = time.January
	case poreport.BucketQuarter:
		month = time.Month((int(month)-1)/3*3 + 1)
	}
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

func reportNextPeriod(start time.Time, bucket string) time.Time {
	switch bucket {
	case poreport.BucketDay:
		return start.AddDate(0, 0, 1)
	case poreport.BucketQuarter:
		return start.AddDate(0, 3, 0)
	case poreport.BucketYear:
		return start.AddDate(1, 0, 0)
	default:
		return start.AddDate(0, 1, 0)
	}
}

type reportPipelineJSON struct {
	UnsoldAmountMinor              json.Number `json:"unsoldAmountMinor"`
	UnsoldMarginMinor              json.Number `json:"unsoldMarginMinor"`
	ExpiredUnboughtAmountMinor     json.Number `json:"expiredUnboughtAmountMinor"`
	ExpiredUnboughtMarginMinor     json.Number `json:"expiredUnboughtMarginMinor"`
	FulfillmentBps                 json.Number `json:"fulfillmentBps"`
	QuantityExtraIncomeAmountMinor json.Number `json:"quantityExtraIncomeAmountMinor"`
	QuantityExtraIncomeMarginMinor json.Number `json:"quantityExtraIncomeMarginMinor"`
	PriceExtraIncomeMinor          json.Number `json:"priceExtraIncomeMinor"`
	PriceLossMinor                 json.Number `json:"priceLossMinor"`
	ClosedLossAmountMinor          json.Number `json:"closedLossAmountMinor"`
	ClosedLossMarginMinor          json.Number `json:"closedLossMarginMinor"`
	NetRealizedVarianceAmountMinor json.Number `json:"netRealizedVarianceAmountMinor"`
	NetRealizedVarianceMarginMinor json.Number `json:"netRealizedVarianceMarginMinor"`
}

func reportPipelineAndVariance(raw []byte) (poreport.PipelineSummary, poreport.VarianceSummary, error) {
	var row reportPipelineJSON
	if err := json.Unmarshal(raw, &row); err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{},
			fmt.Errorf("decode purchase order pipeline and variance: %w", err)
	}
	read := func(value json.Number, field string) (int64, error) {
		return reportExactNumber(value, field)
	}
	unsoldAmount, err := read(row.UnsoldAmountMinor, "pipeline unsold amount")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	unsoldMargin, err := read(row.UnsoldMarginMinor, "pipeline unsold margin")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	expiredUnboughtAmount, err := read(row.ExpiredUnboughtAmountMinor, "pipeline expired unbought amount")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	expiredUnboughtMargin, err := read(row.ExpiredUnboughtMarginMinor, "pipeline expired unbought margin")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	fulfillmentBps, err := read(row.FulfillmentBps, "pipeline fulfillment bps")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	quantityExtraAmount, err := read(row.QuantityExtraIncomeAmountMinor, "quantity extra income amount")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	quantityExtraMargin, err := read(row.QuantityExtraIncomeMarginMinor, "quantity extra income margin")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	priceExtra, err := read(row.PriceExtraIncomeMinor, "price extra income")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	priceLoss, err := read(row.PriceLossMinor, "price loss")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	closedLossAmount, err := read(row.ClosedLossAmountMinor, "closed loss amount")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	closedLossMargin, err := read(row.ClosedLossMarginMinor, "closed loss margin")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	netAmount, err := read(row.NetRealizedVarianceAmountMinor, "net realized variance amount")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	netMargin, err := read(row.NetRealizedVarianceMarginMinor, "net realized variance margin")
	if err != nil {
		return poreport.PipelineSummary{}, poreport.VarianceSummary{}, err
	}
	return poreport.PipelineSummary{
			UnsoldAmountMinor:          unsoldAmount,
			UnsoldMarginMinor:          unsoldMargin,
			ExpiredUnboughtAmountMinor: expiredUnboughtAmount,
			ExpiredUnboughtMarginMinor: expiredUnboughtMargin,
			FulfillmentBps:             fulfillmentBps,
		}, poreport.VarianceSummary{
			QuantityExtraIncomeAmountMinor: quantityExtraAmount,
			QuantityExtraIncomeMarginMinor: quantityExtraMargin,
			UnsoldAmountMinor:              unsoldAmount,
			UnsoldMarginMinor:              unsoldMargin,
			ClosedLossAmountMinor:          closedLossAmount,
			ClosedLossMarginMinor:          closedLossMargin,
			PriceExtraIncomeMinor:          priceExtra,
			PriceLossMinor:                 priceLoss,
			NetRealizedVarianceAmountMinor: netAmount,
			NetRealizedVarianceMarginMinor: netMargin,
		}, nil
}

func purchaseOrderPipelineSQL(schema string) string {
	return fmt.Sprintf(`
WITH latest_revision AS (
    -- Currency is part of the partition: a USD quotation must never add its
    -- cents to an IDR report's Unsold. Select the latest revision's currency
    -- and closure, and filter the leaves by the report currency below.
    SELECT DISTINCT ON (r.quotation_id) r.id AS revision_id,
           r.quotation_id, r.currency, r.created_at, r.validity_days, q.closed_at
    FROM %[1]s.quotation_revisions r
    JOIN %[1]s.quotations q ON q.id = r.quotation_id
    WHERE q.org_id = $1 AND r.org_id = $1
    ORDER BY r.quotation_id, r.revision_number DESC
),
leaves_all AS MATERIALIZED (
    SELECT lr.currency, lr.quotation_id, i.item_no, NULL::integer AS sub_no,
           (i.qty::numeric * 10000) AS quoted_qty_scaled,
           i.marginalized_unit_price::numeric AS quoted_unit_price_minor,
           i.unit_price::numeric AS cost_unit_minor,
           lr.closed_at,
           ((lr.created_at AT TIME ZONE 'Asia/Jakarta')::date + lr.validity_days < $3::date) AS expired
    FROM latest_revision lr
    JOIN %[1]s.quotation_revision_items i ON i.revision_id = lr.revision_id AND i.org_id = $1
    WHERE NOT (i.show_sub_prices AND EXISTS (
        SELECT 1 FROM %[1]s.quotation_revision_sub_items s
        WHERE s.revision_item_id = i.id AND s.org_id = $1
    ))
    UNION ALL
    SELECT lr.currency, lr.quotation_id, i.item_no, s.sub_no,
           (s.qty::numeric * 10000),
           s.unit_price::numeric,
           s.unit_cost::numeric,
           lr.closed_at,
           ((lr.created_at AT TIME ZONE 'Asia/Jakarta')::date + lr.validity_days < $3::date) AS expired
    FROM latest_revision lr
    JOIN %[1]s.quotation_revision_items i ON i.revision_id = lr.revision_id AND i.org_id = $1
    JOIN %[1]s.quotation_revision_sub_items s ON s.revision_item_id = i.id AND s.org_id = $1
    WHERE i.show_sub_prices
),
leaves AS (
    SELECT quotation_id, item_no, sub_no, quoted_qty_scaled,
           quoted_unit_price_minor, cost_unit_minor, closed_at, expired
    FROM leaves_all
    WHERE currency = $2
),
bought AS (
    -- Bought state is cross-revision: a leaf keyed by item/sub is the same
    -- leaf in every revision that carries it. Only saved POs buy quantity.
    SELECT a.quotation_id, a.quotation_item_no AS item_no,
           COALESCE(a.quotation_sub_no, 0) AS sub_no,
           SUM(a.quantity_scaled::numeric) AS bought_qty_scaled,
           SUM(a.revenue_minor::numeric) AS bought_revenue_minor,
           SUM(ROUND(a.quantity_scaled::numeric * a.quoted_unit_price_minor / 10000))
               AS bought_at_quoted_minor
    FROM %[1]s.purchase_order_allocations a
    JOIN %[1]s.purchase_orders po ON po.id = a.purchase_order_id AND po.org_id = a.org_id
    WHERE a.org_id = $1 AND po.org_id = $1 AND po.state = 'saved' AND po.currency = $2
    GROUP BY a.quotation_id, a.quotation_item_no, COALESCE(a.quotation_sub_no, 0)
),
position AS (
    -- A FULL OUTER JOIN keeps a bought allocation whose leaf was removed in a
    -- later revision or whose quotation was deleted. Its realized price
    -- variance survives; the nullable quoted columns make the unsold, closed
    -- loss and quantity-extra gates below contribute zero for that row. A
    -- bought-only row has no closed_at either, so a close can never turn a
    -- removed bought leaf into a loss: there is no quoted quantity to close.
    SELECT COALESCE(b.bought_qty_scaled, 0) AS bought_qty_scaled,
           COALESCE(b.bought_revenue_minor, 0) AS bought_revenue_minor,
           COALESCE(b.bought_at_quoted_minor, 0) AS bought_at_quoted_minor,
           l.quoted_qty_scaled,
           l.quoted_unit_price_minor,
           l.cost_unit_minor,
           l.closed_at,
           l.expired
    FROM leaves l
    FULL OUTER JOIN bought b
      ON b.quotation_id = l.quotation_id
     AND b.item_no = l.item_no
     AND b.sub_no = COALESCE(l.sub_no, 0)
),
classified AS (
    SELECT GREATEST(bought_revenue_minor - bought_at_quoted_minor, 0) AS price_extra,
           GREATEST(bought_at_quoted_minor - bought_revenue_minor, 0) AS price_loss,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled > quoted_qty_scaled
                THEN ROUND((bought_qty_scaled - quoted_qty_scaled)
                           * quoted_unit_price_minor / 10000)
                ELSE 0 END AS quantity_extra_amount,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled > quoted_qty_scaled
                THEN ROUND((bought_qty_scaled - quoted_qty_scaled)
                           * cost_unit_minor / 10000)
                ELSE 0 END AS quantity_extra_cost,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled < quoted_qty_scaled
                     AND closed_at IS NULL
                     AND NOT expired
                THEN ROUND((quoted_qty_scaled - bought_qty_scaled)
                           * quoted_unit_price_minor / 10000)
                ELSE 0 END AS unsold_amount,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled < quoted_qty_scaled
                     AND closed_at IS NULL
                     AND NOT expired
                THEN ROUND((quoted_qty_scaled - bought_qty_scaled)
                           * cost_unit_minor / 10000)
                ELSE 0 END AS unsold_cost,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled < quoted_qty_scaled
                     AND closed_at IS NULL
                     AND expired
                THEN ROUND((quoted_qty_scaled - bought_qty_scaled)
                           * quoted_unit_price_minor / 10000)
                ELSE 0 END AS expired_unbought_amount,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled < quoted_qty_scaled
                     AND closed_at IS NULL
                     AND expired
                THEN ROUND((quoted_qty_scaled - bought_qty_scaled)
                           * cost_unit_minor / 10000)
                ELSE 0 END AS expired_unbought_cost,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled < quoted_qty_scaled
                     AND closed_at IS NOT NULL
                THEN ROUND((quoted_qty_scaled - bought_qty_scaled)
                           * quoted_unit_price_minor / 10000)
                ELSE 0 END AS closed_loss_amount,
           CASE WHEN quoted_qty_scaled IS NOT NULL
                     AND bought_qty_scaled < quoted_qty_scaled
                     AND closed_at IS NOT NULL
                THEN ROUND((quoted_qty_scaled - bought_qty_scaled)
                           * cost_unit_minor / 10000)
                ELSE 0 END AS closed_loss_cost,
           -- Fulfillment coverage is measured on the latest revision's leaves
           -- only: a bought leaf a later revision removed is realized history,
           -- not part of what this quotation currently offers. A removed
           -- bought-only row keeps a zero numerator and never inflates the
           -- ratio.
           CASE WHEN quoted_qty_scaled IS NOT NULL
                THEN bought_qty_scaled
                ELSE 0 END AS bought_on_quoted,
           COALESCE(quoted_qty_scaled, 0) AS quoted_quantity
    FROM position
)
SELECT jsonb_build_object(
    'unsoldAmountMinor', COALESCE(SUM(unsold_amount), 0),
    'unsoldMarginMinor', COALESCE(SUM(unsold_amount - unsold_cost), 0),
    'expiredUnboughtAmountMinor', COALESCE(SUM(expired_unbought_amount), 0),
    'expiredUnboughtMarginMinor', COALESCE(SUM(expired_unbought_amount - expired_unbought_cost), 0),
    -- Bought quantity over quoted quantity in basis points, rounded half away
    -- from zero by numeric ROUND. Above 10000 is a real over-buy and is never
    -- capped; a zero quoted population is 0, not a division.
    'fulfillmentBps', CASE
        WHEN COALESCE(SUM(quoted_quantity), 0) > 0
            THEN ROUND(COALESCE(SUM(bought_on_quoted), 0) * 10000
                       / SUM(quoted_quantity))
        ELSE 0 END,
    'quantityExtraIncomeAmountMinor', COALESCE(SUM(quantity_extra_amount), 0),
    'quantityExtraIncomeMarginMinor',
        COALESCE(SUM(quantity_extra_amount - quantity_extra_cost), 0),
    'priceExtraIncomeMinor', COALESCE(SUM(price_extra), 0),
    'priceLossMinor', COALESCE(SUM(price_loss), 0),
    'closedLossAmountMinor', COALESCE(SUM(closed_loss_amount), 0),
    'closedLossMarginMinor',
        COALESCE(SUM(closed_loss_amount - closed_loss_cost), 0),
    'netRealizedVarianceAmountMinor',
        COALESCE(SUM(quantity_extra_amount + price_extra - price_loss
                     - closed_loss_amount), 0),
    'netRealizedVarianceMarginMinor',
        COALESCE(SUM(quantity_extra_amount - quantity_extra_cost
                     + price_extra - price_loss
                     - (closed_loss_amount - closed_loss_cost)), 0)
)
FROM classified
`, schema)
}

func purchaseOrderReportSQL(schema string) string {
	return fmt.Sprintf(`
WITH base_population AS NOT MATERIALIZED (
    SELECT po.id, po.received_date, po.business_category,
           po.subtotal_minor, po.discount_minor, po.adjustment_minor,
           po.quotation_id, po.source_revision,
           po.former_quotation_id, po.former_source_revision, po.currency,
           (po.received_date >= $3::date AND po.received_date < $4::date) AS is_actual,
           (po.received_date < $6::date) AS is_history
    FROM %[1]s.purchase_orders po
    WHERE po.org_id = $1
      AND po.state = 'saved'
      AND po.currency = $2
      AND po.received_date < $4::date
      AND (
          $5 = 'all'
          OR ($5 = 'UNASSIGNED' AND po.business_category = '')
          OR po.business_category = $5
      )
),
item_alloc_agg AS (
    -- Allocation-backed lines resolve cost from the stored snapshot. The
    -- allocation's revenue is the actual PO line net, not a re-priced quotation
    -- amount; a missing cost snapshot leaves the line uncosted.
    --
    -- The snapshot is trusted while the allocation still names the PO's current
    -- or former source leaf. A permanently deleted quotation clears the revision
    -- pointer (the column-list SET NULL) but keeps the frozen cost, and that
    -- snapshot is already in the PO's currency, so the line stays costed on its
    -- historical basis. A live source must still resolve in this partition and
    -- agree with the allocation: a detached or foreign link is not trusted and
    -- falls back to the legacy join below instead of inventing profit from an
    -- unreadable basis.
    SELECT a.purchase_order_item_id,
           COUNT(*) AS alloc_count,
           COALESCE(SUM(a.revenue_minor::numeric)
                    FILTER (WHERE a.cost_unit_minor IS NOT NULL), 0) AS alloc_costed,
           COALESCE(SUM(a.quantity_scaled::numeric * a.cost_unit_minor), 0) AS alloc_capital_scaled
    FROM %[1]s.purchase_order_allocations a
    JOIN base_population bp ON bp.id = a.purchase_order_id
    LEFT JOIN %[1]s.quotation_revisions source
      ON source.id = a.source_revision_id
     AND source.org_id = $1
    WHERE a.org_id = $1
      AND a.quotation_id = COALESCE(bp.quotation_id, bp.former_quotation_id)
      AND a.source_revision = COALESCE(bp.source_revision, bp.former_source_revision)
      AND (
          -- Only a genuinely source-missing PO may bypass the live proof: the
          -- deletion cleared the revision pointer, and the frozen currency
          -- snapshot remains its historical basis.
          (bp.quotation_id IS NULL AND a.source_revision_id IS NULL)
          -- A live source must still agree with the allocation and the PO's
          -- currency partition; a live PO whose allocation lost its revision
          -- pointer, or a detached or foreign link, is not trusted.
          OR (
              source.id IS NOT NULL
              AND source.currency = bp.currency
              AND source.quotation_id = a.quotation_id
              AND source.revision_number = a.source_revision
          )
      )
    GROUP BY a.purchase_order_item_id
),
item_metrics AS (
    -- Resolve each item independently so a mixed historical PO keeps the cost
    -- of allocated lines, matched legacy lines, and uncosted null-ref lines. An
    -- extra line (#655) is a pass-through expense: it contributes neither cost
    -- nor capital, and its full net is its own Extra Expense bucket.
    SELECT po.id AS po_id,
           CASE
               WHEN poi.line_kind = 'extra' THEN 0::numeric
               WHEN ia.alloc_count > 0 THEN ia.alloc_costed
               WHEN resolved.cost_unit IS NOT NULL THEN poi.net_minor::numeric
               ELSE 0::numeric
           END AS item_costed,
           CASE
               WHEN poi.line_kind = 'extra' THEN 0::numeric
               WHEN ia.alloc_count > 0 THEN ia.alloc_capital_scaled
               WHEN resolved.cost_unit IS NOT NULL THEN poi.quantity_scaled::numeric * resolved.cost_unit
               ELSE 0::numeric
           END AS item_capital_scaled,
           CASE
               WHEN poi.line_kind = 'extra' THEN poi.net_minor::numeric
               ELSE 0::numeric
           END AS item_extra_expense
    FROM base_population po
    JOIN %[1]s.purchase_order_items poi
      ON poi.purchase_order_id = po.id AND poi.org_id = $1
    LEFT JOIN item_alloc_agg ia ON ia.purchase_order_item_id = poi.id
    LEFT JOIN %[1]s.quotation_revisions revision
           ON ia.alloc_count IS NULL
          AND revision.org_id = $1
          AND revision.quotation_id = po.quotation_id
          AND revision.revision_number = po.source_revision
          AND revision.currency = po.currency
    LEFT JOIN %[1]s.quotation_revision_items item
           ON item.org_id = $1
          AND item.revision_id = revision.id
          AND item.item_no = poi.quotation_item_no
    LEFT JOIN %[1]s.quotation_revision_sub_items sub
           ON sub.org_id = $1
          AND sub.revision_item_id = item.id
          AND sub.sub_no = poi.quotation_sub_no
    CROSS JOIN LATERAL (
        SELECT CASE
            WHEN poi.quotation_item_no IS NULL THEN NULL
            WHEN poi.quotation_sub_no IS NULL THEN item.unit_price
            ELSE sub.unit_cost
        END AS cost_unit
    ) resolved
),
po_item_totals AS (
    SELECT po_id,
           COALESCE(SUM(item_costed), 0) AS costed,
           COALESCE(SUM(item_extra_expense), 0) AS extra_expense,
           ROUND(COALESCE(SUM(item_capital_scaled), 0) / 10000) AS capital
    FROM item_metrics
    GROUP BY po_id
),
po_metrics AS (
    SELECT po.id,
           po.received_date,
           po.business_category,
           po.subtotal_minor::numeric - po.discount_minor + po.adjustment_minor AS amount,
           COALESCE(it.costed, 0) AS costed,
           COALESCE(it.extra_expense, 0) AS extra_expense,
           COALESCE(it.capital, 0) AS capital,
           (po.discount_minor <> 0 OR po.adjustment_minor <> 0) AS legacy_adjustment,
           (po.quotation_id IS NULL) AS source_missing,
           po.is_actual,
           po.is_history
    FROM base_population po
    LEFT JOIN po_item_totals it ON it.po_id = po.id
),
actual_rows AS (
    SELECT date_trunc(
               CASE $7
                   WHEN 'day' THEN 'day'
                   WHEN 'month' THEN 'month'
                   WHEN 'quarter' THEN 'quarter'
                   ELSE 'year'
               END,
               po.received_date
           )::date AS bucket_start,
           CASE WHEN po.business_category = '' THEN 'UNASSIGNED' ELSE po.business_category END AS category,
           po.amount, po.costed, po.extra_expense, po.capital,
           po.source_missing, po.legacy_adjustment
    FROM po_metrics po
    WHERE po.is_actual
),
actual_cube AS (
    -- GROUPING(bucket_start, category): 0 = both keys, 1 = period only,
    -- 2 = category only, 3 = the grand total. One CUBE pass replaces the four
    -- separate aggregates, so totals, periods, categories and the series all
    -- come from the same scanned rows.
    SELECT bucket_start,
           category,
           COUNT(*) AS po_count,
           SUM(amount) AS amount,
           SUM(costed) AS costed,
           SUM(extra_expense) AS extra_expense,
           SUM(capital) AS capital,
           COUNT(*) FILTER (WHERE source_missing) AS source_missing_count,
           COUNT(*) FILTER (WHERE legacy_adjustment) AS legacy_adjustment_count,
           GROUPING(bucket_start, category) AS grouping
    FROM actual_rows
    GROUP BY CUBE(bucket_start, category)
),
history_metrics AS (
    SELECT date_trunc('month', received_date)::date AS month_start,
           COUNT(*) AS po_count,
           SUM(amount) AS amount,
           SUM(costed) AS costed,
           SUM(extra_expense) AS extra_expense,
           SUM(capital) AS capital
    FROM po_metrics
    WHERE received_date < $6::date
    GROUP BY 1
),
daily_metrics AS (
    -- The elapsed portion of the current month. Days without orders are
    -- intentionally absent; the domain fills them as zero observations.
    SELECT date_trunc('day', received_date)::date AS day_start,
           COUNT(*) AS po_count,
           SUM(amount) AS amount,
           SUM(costed) AS costed,
           SUM(extra_expense) AS extra_expense,
           SUM(capital) AS capital
    FROM po_metrics
    WHERE received_date >= date_trunc('month', $8::date)::date
      AND received_date <= $8::date
    GROUP BY 1
),
facet_rollup AS (
    SELECT po.currency,
           bool_or(po.business_category = '') AS has_unassigned
    FROM %[1]s.purchase_orders po
    WHERE po.org_id = $1
      AND po.state = 'saved'
      AND po.received_date >= $3::date
      AND po.received_date < $4::date
    GROUP BY po.currency
),
population_counts AS (
    -- Issue #648: population health for the selected currency. These are
    -- deliberately outside the date and category filters: an unallocated
    -- record or a lapsed offer is a fact about the population, not about the
    -- range the screen happens to show. Quotations carry no organization
    -- column (029 keeps one tenant per deployment), so the quotation count is
    -- currency-scoped only, exactly as the fulfillment read is.
    SELECT
        (
            -- The pre-#650 shape: a saved order with no allocation row at all.
            -- A record whose every line is a deliberate extra also owns no
            -- allocation and is counted, because the predicate is the set.
            SELECT COUNT(*)
            FROM %[1]s.purchase_orders po
            WHERE po.org_id = $1
              AND po.state = 'saved'
              AND po.currency = $2
              AND NOT EXISTS (
                  SELECT 1
                  FROM %[1]s.purchase_order_allocations a
                  WHERE a.purchase_order_id = po.id AND a.org_id = $1
              )
        ) AS unallocated_po_count,
        (
            -- A quotation-kind line that names no quotation leaf must fall
            -- back to the legacy join, which cannot resolve its cost. An extra
            -- line is nil-reference by design and is not a legacy line.
            SELECT COUNT(*)
            FROM %[1]s.purchase_orders po
            WHERE po.org_id = $1
              AND po.state = 'saved'
              AND po.currency = $2
              AND EXISTS (
                  SELECT 1
                  FROM %[1]s.purchase_order_items poi
                  WHERE poi.purchase_order_id = po.id AND poi.org_id = $1
                    AND poi.quotation_item_no IS NULL
                    AND poi.line_kind <> 'extra'
              )
        ) AS legacy_fallback_po_count,
        (
            -- The latest issued revision is the one that dates the offer, the
            -- same choice the fulfillment read makes: a quotation whose latest
            -- revision is another currency is not an offer in this partition.
            -- Expiry is the company's WIB calendar day, and the last valid day
            -- itself is still valid, exactly as quotationExpiryAt decides it.
            SELECT COUNT(*)
            FROM (
                SELECT DISTINCT ON (r.quotation_id)
                       r.currency, r.created_at, r.validity_days, q.closed_at
                FROM %[1]s.quotation_revisions r
                JOIN %[1]s.quotations q ON q.id = r.quotation_id
                WHERE q.org_id = $1 AND r.org_id = $1
                ORDER BY r.quotation_id, r.revision_number DESC
            ) latest
            WHERE latest.currency = $2
              AND latest.closed_at IS NULL
              AND (latest.created_at AT TIME ZONE 'Asia/Jakarta')::date
                  + latest.validity_days < $8::date
        ) AS expired_unclosed_quotation_count
)
SELECT
    (SELECT jsonb_build_object(
        'poCount', po_count,
        'amountMinor', COALESCE(amount, 0),
        'costedMinor', COALESCE(costed, 0),
        'extraExpenseMinor', COALESCE(extra_expense, 0),
        'capitalMinor', COALESCE(capital, 0),
        'sourceMissingPoCount', source_missing_count,
        'legacyAdjustmentPoCount', legacy_adjustment_count,
        'unallocatedPoCount', unallocated_po_count,
        'legacyFallbackPoCount', legacy_fallback_po_count,
        'expiredUnclosedQuotationCount', expired_unclosed_quotation_count
     ) FROM actual_cube, population_counts WHERE grouping = 3),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'periodStart', to_char(bucket_start, 'YYYY-MM-DD'),
        'poCount', po_count,
        'amountMinor', amount,
        'costedMinor', costed,
        'extraExpenseMinor', extra_expense,
        'capitalMinor', capital
     ) ORDER BY bucket_start), '[]'::jsonb) FROM actual_cube WHERE grouping = 1),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'businessCategory', category,
        'poCount', po_count,
        'amountMinor', amount,
        'costedMinor', costed,
        'extraExpenseMinor', extra_expense,
        'capitalMinor', capital
     ) ORDER BY category), '[]'::jsonb) FROM actual_cube WHERE grouping = 2),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'periodStart', to_char(bucket_start, 'YYYY-MM-DD'),
        'businessCategory', category,
        'marginMinor', costed - capital,
        'capitalMinor', capital
     ) ORDER BY bucket_start, category), '[]'::jsonb) FROM actual_cube WHERE grouping = 0),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'monthStart', to_char(month_start, 'YYYY-MM-DD'),
        'poCount', po_count,
        'amountMinor', amount,
        'costedMinor', costed,
        'extraExpenseMinor', extra_expense,
        'capitalMinor', capital
     ) ORDER BY month_start), '[]'::jsonb) FROM history_metrics),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'date', to_char(day_start, 'YYYY-MM-DD'),
        'poCount', po_count,
        'amountMinor', amount,
        'costedMinor', costed,
        'extraExpenseMinor', extra_expense,
        'capitalMinor', capital
     ) ORDER BY day_start), '[]'::jsonb) FROM daily_metrics),
    (SELECT COALESCE(jsonb_agg(currency ORDER BY currency), '[]'::jsonb) FROM facet_rollup),
    (SELECT COALESCE((SELECT has_unassigned FROM facet_rollup WHERE currency = $2), false))
`, schema)
}
