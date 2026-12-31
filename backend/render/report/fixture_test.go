package report

import (
	"os"
	"testing"
	"time"

	"vera-app/backend/poreport"
)

func testFonts() *faces {
	f, err := loadFaces(os.DirFS("../../assets"))
	if err != nil {
		panic(err)
	}
	return f
}

func testReportRenderer(snapshot poreport.Report) (*reportRenderer, error) {
	if err := ValidateSnapshot(snapshot); err != nil {
		return nil, err
	}
	loaded := testFonts()
	renderer := &reportRenderer{
		snapshot: snapshot,
		faces:    loaded,
		pal:      defaultPalette(),
		canvas:   newCanvas(loaded),
	}
	renderer.draw()
	return renderer, nil
}

func monthStart(year int, month time.Month) string {
	return time.Date(year, month, 1, 0, 0, 0, 0, time.UTC).Format(time.DateOnly)
}

func pointer(value int64) *int64 { return &value }

var fixtureCategoryCodes = []string{
	poreport.CategoryFm, poreport.CategoryFab, poreport.CategorySupplyGeneral,
	poreport.CategoryOthers, poreport.CategoryUnassigned,
}

var fixtureCategoryLabels = []string{
	"Facility Management", "Fabrication", "Goods Supply & General", "Others", "Unassigned",
}

var (
	fixtureValueWeights   = []int64{40, 30, 20, 8, 2}
	fixtureCapitalWeights = []int64{36, 31, 21, 12, 0}
)

type fixtureCell struct {
	amount   int64
	costed   int64
	uncosted int64
	capital  int64
	margin   int64
}

func fixtureGrid(periods []poreport.Metrics) [][]fixtureCell {
	grid := make([][]fixtureCell, len(periods))
	for periodIndex, period := range periods {
		amount := distribute(period.AmountMinor, fixtureValueWeights)
		uncosted := distribute(period.UncostedMinor, fixtureValueWeights)
		capital := distribute(period.CapitalMinor, fixtureCapitalWeights)
		cells := make([]fixtureCell, len(fixtureCategoryCodes))
		for categoryIndex := range fixtureCategoryCodes {
			costed := amount[categoryIndex] - uncosted[categoryIndex]
			cells[categoryIndex] = fixtureCell{
				amount:   amount[categoryIndex],
				costed:   costed,
				uncosted: uncosted[categoryIndex],
				capital:  capital[categoryIndex],
				margin:   costed - capital[categoryIndex],
			}
		}
		grid[periodIndex] = cells
	}
	return grid
}

func fixtureRatio(numerator, denominator int64) *int64 {
	ratio, err := poreport.RatioBps(numerator, denominator)
	if err != nil {
		panic(err)
	}
	return ratio
}

func fixtureMetrics(poCount int64, cells []fixtureCell) poreport.Metrics {
	var amount, costed, uncosted, capital, margin int64
	for _, cell := range cells {
		amount += cell.amount
		costed += cell.costed
		uncosted += cell.uncosted
		capital += cell.capital
		margin += cell.margin
	}
	return poreport.Metrics{
		PoCount:       poCount,
		AmountMinor:   amount,
		CostedMinor:   costed,
		UncostedMinor: uncosted,
		CapitalMinor:  capital,
		MarginMinor:   margin,
		MarginBps:     fixtureRatio(margin, capital),
		CoverageBps:   fixtureRatio(costed, amount),
	}
}

func fixtureCategorySeries(grid [][]fixtureCell) []poreport.CategorySeries {
	series := make([]poreport.CategorySeries, 0, len(fixtureCategoryCodes))
	for categoryIndex, code := range fixtureCategoryCodes {
		points := make([]*int64, 0, len(grid))
		present := false
		for _, row := range grid {
			cell := row[categoryIndex]
			ratio := fixtureRatio(cell.margin, cell.capital)
			if ratio != nil {
				present = true
			}
			points = append(points, ratio)
		}
		if !present {
			continue
		}
		series = append(series, poreport.CategorySeries{BusinessCategory: code, MarginBps: points})
	}
	return series
}

func fixtureCategories(grid [][]fixtureCell, counts []int64) []poreport.Category {
	categories := make([]poreport.Category, 0, len(fixtureCategoryCodes))
	for categoryIndex, code := range fixtureCategoryCodes {
		cells := make([]fixtureCell, 0, len(grid))
		for _, row := range grid {
			cells = append(cells, row[categoryIndex])
		}
		categories = append(categories, poreport.Category{
			BusinessCategory: code,
			Label:            fixtureCategoryLabels[categoryIndex],
			Metrics:          fixtureMetrics(counts[categoryIndex], cells),
		})
	}
	return categories
}

func samplePeriodMetrics() []poreport.Metrics {
	periods := make([]poreport.Metrics, 0, 12)
	for month := 1; month <= 12; month++ {
		metrics := poreport.Metrics{
			PoCount:       2,
			AmountMinor:   100_000_000,
			CostedMinor:   90_000_000,
			UncostedMinor: 10_000_000,
			CapitalMinor:  70_000_000,
			MarginMinor:   20_000_000,
		}
		switch month {
		case 3:
			metrics.CapitalMinor = 120_000_000
			metrics.MarginMinor = -30_000_000
		case 6:
			metrics.CostedMinor = 0
			metrics.UncostedMinor = 100_000_000
			metrics.CapitalMinor = 0
			metrics.MarginMinor = 0
		case 12:
			metrics.AmountMinor = 134_567_890
			metrics.CostedMinor = 10_000_000
			metrics.UncostedMinor = 124_567_890
			metrics.CapitalMinor = 60_000_000
			metrics.MarginMinor = -50_000_000
		}
		periods = append(periods, metrics)
	}
	return periods
}

func sampleReport() poreport.Report {
	base := samplePeriodMetrics()
	grid := fixtureGrid(base)

	periods := make([]poreport.Period, 0, len(base))
	for index, metrics := range base {
		periods = append(periods, poreport.Period{
			PeriodStart: monthStart(2025, time.Month(index+1)),
			Partial:     index == len(base)-1,
			InProgress:  index == len(base)-1,
			Metrics:     fixtureMetrics(metrics.PoCount, grid[index]),
		})
	}

	categoryCounts := []int64{8, 6, 5, 3, 2}
	categories := fixtureCategories(grid, categoryCounts)

	totalCells := make([]fixtureCell, 0, len(grid)*len(fixtureCategoryCodes))
	periodCount := int64(0)
	for _, metrics := range base {
		periodCount += metrics.PoCount
	}
	for _, row := range grid {
		totalCells = append(totalCells, row...)
	}
	totals := fixtureMetrics(periodCount, totalCells)

	monthly := make([]poreport.ProjectedBucket, 0, 12)
	for month := 1; month <= 12; month++ {
		monthly = append(monthly, poreport.ProjectedBucket{
			PeriodStart:     monthStart(2026, time.Month(month)),
			AmountLowMinor:  8_000_000,
			AmountBaseMinor: 10_000_000,
			AmountHighMinor: 13_000_000,
			CapitalMinor:    7_500_000,
			MarginMinor:     2_500_000,
			MarginBps:       fixtureRatio(2_500_000, 7_500_000),
			SampleSize:      6,
			Source:          poreport.SourceSameCalendarMonth,
		})
	}
	yearly := make([]poreport.ProjectedBucket, 0, 3)
	for year := 2026; year <= 2028; year++ {
		yearly = append(yearly, poreport.ProjectedBucket{
			PeriodStart:     monthStart(year, time.January),
			AmountLowMinor:  100_000_000,
			AmountBaseMinor: 120_000_000,
			AmountHighMinor: 150_000_000,
			CapitalMinor:    90_000_000,
			MarginMinor:     30_000_000,
			MarginBps:       fixtureRatio(30_000_000, 90_000_000),
			SampleSize:      12,
			Source:          poreport.SourceTrailingTwelveCompleteMonths,
		})
	}
	basis := poreport.ProjectionBasis{
		HistoryFrom: "2024-07-01", HistoryTo: "2025-12-01",
		CompleteMonths: 17, PoCount: 34, AsOf: "2025-12-20",
	}

	return poreport.Report{
		GeneratedAt: "2025-12-20T08:30:00Z",
		AsOf:        "2025-12-20",
		Filter: poreport.Query{
			From: "2025-01-01", To: "2025-12-20", Bucket: poreport.BucketMonth,
			Category: poreport.CategoryAll, Currency: "IDR",
		},
		Company: poreport.Company{
			Name:    "PT. Arcon Penta Persada",
			Address: "Komp. Ruko Legenda Gemilang, Blok D. No. 12, Baloi Permai, Batam",
		},
		Population: poreport.Population{
			AvailableCurrencies:  []string{"IDR", "USD"},
			HasUnassigned:        true,
			SourceMissingPoCount: 2,
		},
		Totals:         totals,
		Periods:        periods,
		Categories:     categories,
		CategorySeries: fixtureCategorySeries(grid),
		Projection: poreport.Projection{
			Monthly: poreport.ProjectionSeries{
				Status:  poreport.ProjectionStatusAvailable,
				Method:  poreport.MethodMonthly,
				Basis:   basis,
				Buckets: monthly,
			},
			Yearly: poreport.ProjectionSeries{
				Status:  poreport.ProjectionStatusAvailable,
				Method:  poreport.MethodYearly,
				Basis:   basis,
				Buckets: yearly,
			},
		},
		CurrentProjection: unavailableCurrentProjection(
			poreport.ProjectionModeNone, poreport.ReasonNotCurrentPeriod,
			poreport.MethodCurrentNone, poreport.CurrentProjectionBasis{AsOf: "2025-12-20"}),
		Notes: []poreport.Note{{
			Code: "legacy_order_adjustment",
			Text: "Some purchase orders in this range carry a retired whole-order discount or adjustment. " +
				"The amount includes it, but it is not supplier cost and no margin is inferred from it.",
		}},
	}
}

func unavailableProjectionReport() poreport.Report {
	snapshot := sampleReport()
	basis := poreport.ProjectionBasis{AsOf: "2025-12-20"}
	snapshot.Projection = poreport.Projection{
		Monthly: poreport.ProjectionSeries{
			Status: poreport.ProjectionStatusUnavailable,
			Reason: poreport.ReasonInsufficientHistory,
			Method: poreport.MethodMonthly,
			Basis:  basis,
		},
		Yearly: poreport.ProjectionSeries{
			Status: poreport.ProjectionStatusUnavailable,
			Reason: poreport.ReasonInsufficientHistory,
			Method: poreport.MethodYearly,
			Basis:  basis,
		},
	}
	return snapshot
}

func unavailableCurrentProjection(mode, reason, method string, basis poreport.CurrentProjectionBasis) poreport.CurrentProjection {
	return poreport.CurrentProjection{
		Mode:    mode,
		Status:  poreport.ProjectionStatusUnavailable,
		Reason:  reason,
		Method:  method,
		Basis:   basis,
		Buckets: []poreport.ProjectedBucket{},
	}
}

func dayReport() poreport.Report {
	snapshot := sampleReport()
	snapshot.GeneratedAt = "2026-11-19T08:30:00Z"
	snapshot.AsOf = "2026-11-19"
	snapshot.Filter = poreport.Query{
		From: "2026-11-01", To: "2026-12-01", Bucket: poreport.BucketDay,
		Category: poreport.CategoryAll, Currency: "IDR",
	}

	base := make([]poreport.Metrics, 0, 30)
	for day := 1; day <= 30; day++ {
		metrics := poreport.Metrics{}
		if day <= 19 {
			metrics = poreport.Metrics{
				PoCount:       1,
				AmountMinor:   10_000_000,
				CostedMinor:   9_000_000,
				UncostedMinor: 1_000_000,
				CapitalMinor:  8_000_000,
				MarginMinor:   2_000_000,
			}
		}
		base = append(base, metrics)
	}
	grid := fixtureGrid(base)
	periods := make([]poreport.Period, 0, len(base))
	for index, metrics := range base {
		start := time.Date(2026, time.November, index+1, 0, 0, 0, 0, time.UTC)
		periods = append(periods, poreport.Period{
			PeriodStart: start.Format(time.DateOnly),
			InProgress:  index == 18,
			Metrics:     fixtureMetrics(metrics.PoCount, grid[index]),
		})
	}
	snapshot.Periods = periods

	categoryCounts := []int64{8, 5, 3, 2, 1}
	snapshot.Categories = fixtureCategories(grid, categoryCounts)
	snapshot.CategorySeries = fixtureCategorySeries(grid)

	totalCells := make([]fixtureCell, 0, len(grid)*len(fixtureCategoryCodes))
	for _, row := range grid {
		totalCells = append(totalCells, row...)
	}
	snapshot.Totals = fixtureMetrics(19, totalCells)

	future := make([]poreport.ProjectedBucket, 0, 11)
	for day := 20; day <= 30; day++ {
		future = append(future, poreport.ProjectedBucket{
			PeriodStart:     time.Date(2026, time.November, day, 0, 0, 0, 0, time.UTC).Format(time.DateOnly),
			AmountLowMinor:  8_000_000,
			AmountBaseMinor: 10_000_000,
			AmountHighMinor: 12_000_000,
			CapitalMinor:    8_000_000,
			MarginMinor:     2_000_000,
			MarginBps:       fixtureRatio(2_000_000, 8_000_000),
			SampleSize:      19,
			Source:          poreport.SourceElapsedDays,
		})
	}
	snapshot.CurrentProjection = poreport.CurrentProjection{
		Mode:   poreport.ProjectionModeDay,
		Status: poreport.ProjectionStatusAvailable,
		Method: poreport.MethodCurrentDay,
		Basis: poreport.CurrentProjectionBasis{
			From: "2026-11-01", To: "2026-11-20", Units: 19, PoCount: 19, AsOf: "2026-11-19",
		},
		Buckets: future,
	}
	return snapshot
}

func currentYearReport() poreport.Report {
	snapshot := sampleReport()
	snapshot.GeneratedAt = "2026-11-19T08:30:00Z"
	snapshot.AsOf = "2026-11-19"
	snapshot.Filter = poreport.Query{
		From: "2026-01-01", To: "2027-01-01", Bucket: poreport.BucketMonth,
		Category: poreport.CategoryAll, Currency: "IDR",
	}

	base := make([]poreport.Metrics, 0, 12)
	for month := 1; month <= 12; month++ {
		metrics := poreport.Metrics{}
		if month <= 11 {
			metrics = poreport.Metrics{
				PoCount:       2,
				AmountMinor:   100_000_000,
				CostedMinor:   90_000_000,
				UncostedMinor: 10_000_000,
				CapitalMinor:  70_000_000,
				MarginMinor:   20_000_000,
			}
		}
		base = append(base, metrics)
	}
	grid := fixtureGrid(base)
	periods := make([]poreport.Period, 0, len(base))
	for index, metrics := range base {
		periods = append(periods, poreport.Period{
			PeriodStart: monthStart(2026, time.Month(index+1)),
			InProgress:  index == 10,
			Metrics:     fixtureMetrics(metrics.PoCount, grid[index]),
		})
	}
	snapshot.Periods = periods
	snapshot.Categories = fixtureCategories(grid, []int64{8, 6, 4, 3, 1})
	snapshot.CategorySeries = fixtureCategorySeries(grid)

	totalCells := make([]fixtureCell, 0, len(grid)*len(fixtureCategoryCodes))
	for _, row := range grid {
		totalCells = append(totalCells, row...)
	}
	snapshot.Totals = fixtureMetrics(22, totalCells)

	currentMonth := periods[10].Metrics
	snapshot.CurrentProjection = poreport.CurrentProjection{
		Mode:   poreport.ProjectionModeMonth,
		Status: poreport.ProjectionStatusAvailable,
		Method: poreport.MethodCurrentMonth,
		Basis: poreport.CurrentProjectionBasis{
			From: "2025-12-01", To: "2026-11-01", Units: 11, PoCount: 22, AsOf: "2026-11-19",
		},
		Buckets: []poreport.ProjectedBucket{{
			PeriodStart:     "2026-12-01",
			AmountLowMinor:  80_000_000,
			AmountBaseMinor: 100_000_000,
			AmountHighMinor: 120_000_000,
			CapitalMinor:    70_000_000,
			MarginMinor:     30_000_000,
			MarginBps:       fixtureRatio(30_000_000, 70_000_000),
			SampleSize:      11,
			Source:          poreport.SourceTrailingCompleteMonths,
		}},
		CurrentMonth: &poreport.CurrentMonthProjection{
			Actual: currentMonth,
			Remainder: poreport.CurrentProjectionRemainder{
				LowMinor:     44_000_000,
				BaseMinor:    55_000_000,
				HighMinor:    66_000_000,
				CapitalMinor: 44_000_000,
				MarginMinor:  11_000_000,
				MarginBps:    fixtureRatio(11_000_000, 44_000_000),
				SampleSize:   19,
				Source:       poreport.SourceElapsedDays,
			},
		},
	}
	return snapshot
}

func unavailableCurrentReport() poreport.Report {
	snapshot := dayReport()
	snapshot.CurrentProjection = unavailableCurrentProjection(
		poreport.ProjectionModeDay, poreport.ReasonInsufficientDays, poreport.MethodCurrentDay,
		poreport.CurrentProjectionBasis{
			From: "2026-11-01", To: "2026-11-20", Units: 3, PoCount: 2, AsOf: "2026-11-19",
		})
	return snapshot
}

func monthSummaryFromSnapshot(t *testing.T, snapshot poreport.Report) *poreport.MonthSummary {
	t.Helper()
	asOf, err := time.Parse(time.DateOnly, snapshot.AsOf)
	if err != nil {
		t.Fatalf("snapshot asOf %q: %v", snapshot.AsOf, err)
	}
	current := snapshot.CurrentProjection
	var daily []poreport.HistoryDay
	switch current.Mode {
	case poreport.ProjectionModeDay:
		for _, period := range snapshot.Periods {
			if period.PeriodStart > snapshot.AsOf {
				continue
			}
			daily = append(daily, poreport.HistoryDay{Date: period.PeriodStart, Metrics: period.Metrics})
		}
	case poreport.ProjectionModeMonth:
		monthStart := snapshot.AsOf[:7] + "-01"
		for _, period := range snapshot.Periods {
			if period.PeriodStart != monthStart {
				continue
			}
			daily = append(daily, poreport.HistoryDay{Date: period.PeriodStart, Metrics: period.Metrics})
		}
	default:
		t.Fatalf("snapshot current projection mode %q cannot own a month summary", current.Mode)
	}
	summary, err := poreport.BuildMonthSummary(
		snapshot.Periods, daily, current, snapshot.Filter, asOf, false)
	if err != nil {
		t.Fatalf("BuildMonthSummary: %v", err)
	}
	if summary == nil {
		t.Fatalf("BuildMonthSummary returned no summary for filter %+v and as-of %s",
			snapshot.Filter, snapshot.AsOf)
	}
	return summary
}

func dayMonthFixture(t *testing.T) poreport.Report {
	t.Helper()
	snapshot := dayReport()
	future := poreport.Metrics{
		PoCount: 1, AmountMinor: 7_777_000, CostedMinor: 7_000_000,
		UncostedMinor: 777_000, CapitalMinor: 6_000_000, MarginMinor: 1_000_000,
	}
	metrics := make([]poreport.Metrics, 0, len(snapshot.Periods))
	for _, period := range snapshot.Periods {
		if period.PeriodStart == "2026-11-25" {
			period.Metrics = future
		}
		metrics = append(metrics, period.Metrics)
	}
	grid := fixtureGrid(metrics)
	periods := make([]poreport.Period, 0, len(metrics))
	for index, row := range metrics {
		start := time.Date(2026, time.November, index+1, 0, 0, 0, 0, time.UTC)
		periods = append(periods, poreport.Period{
			PeriodStart: start.Format(time.DateOnly),
			InProgress:  index == 18,
			Metrics:     fixtureMetrics(row.PoCount, grid[index]),
		})
	}
	snapshot.Periods = periods
	snapshot.Categories = fixtureCategories(grid, []int64{8, 5, 3, 2, 2})
	snapshot.CategorySeries = fixtureCategorySeries(grid)

	totalCells := make([]fixtureCell, 0, len(grid)*len(fixtureCategoryCodes))
	for _, row := range grid {
		totalCells = append(totalCells, row...)
	}
	snapshot.Totals = fixtureMetrics(20, totalCells)
	snapshot.MonthSummary = monthSummaryFromSnapshot(t, snapshot)
	return snapshot
}

func yearMonthFixture(t *testing.T) poreport.Report {
	t.Helper()
	snapshot := currentYearReport()
	snapshot.MonthSummary = monthSummaryFromSnapshot(t, snapshot)
	return snapshot
}

func emptyMonthReport(t *testing.T) poreport.Report {
	t.Helper()
	snapshot := dayReport()
	asOf, err := time.Parse(time.DateOnly, snapshot.AsOf)
	if err != nil {
		t.Fatalf("snapshot asOf %q: %v", snapshot.AsOf, err)
	}
	snapshot.Totals = poreport.Metrics{}
	snapshot.Periods = nil
	snapshot.Categories = nil
	snapshot.CategorySeries = nil
	snapshot.Notes = nil
	snapshot.Population.SourceMissingPoCount = 0
	snapshot.Population.HasUnassigned = false
	snapshot.CurrentProjection = poreport.ProjectCurrent(
		nil, nil, snapshot.Filter, asOf, false, false)
	snapshot.MonthSummary = monthSummaryFromSnapshot(t, snapshot)
	return snapshot
}

func assertMonthSummaryFootsToSnapshot(t *testing.T, name string, snapshot poreport.Report) {
	t.Helper()
	summary := snapshot.MonthSummary
	if summary == nil {
		t.Fatalf("%s has no monthSummary", name)
	}
	current := snapshot.CurrentProjection
	if summary.AsOf != snapshot.AsOf {
		t.Errorf("%s summary asOf = %s; want %s", name, summary.AsOf, snapshot.AsOf)
	}
	if summary.Month != firstSeven(snapshot.AsOf) {
		t.Errorf("%s summary month = %s; want the as-of month %s",
			name, summary.Month, firstSeven(snapshot.AsOf))
	}
	if summary.From != summary.Month+"-01" || summary.To != nextMonthFirst(summary.Month) {
		t.Errorf("%s summary from/to = %s/%s; want the calendar month %s",
			name, summary.From, summary.To, summary.Month)
	}
	if summary.Mode != current.Mode {
		t.Errorf("%s summary mode = %s; want the current projection's %s", name, summary.Mode, current.Mode)
	}

	var elapsed, future []poreport.Metrics
	for _, period := range snapshot.Periods {
		switch {
		case period.PeriodStart >= summary.Month+"-01" && period.PeriodStart <= snapshot.AsOf:
			elapsed = append(elapsed, period.Metrics)
		case period.PeriodStart > snapshot.AsOf && firstSeven(period.PeriodStart) == summary.Month:
			future = append(future, period.Metrics)
		}
	}
	wantActual := sumMetrics(elapsed)
	if got, want := metricsFields(summary.Actual), metricsFields(wantActual); got != want {
		t.Errorf("%s summary actual = %v; want the elapsed period rows %v", name, got, want)
	}
	assertDerivedMetrics(t, name+" summary actual", summary.Actual)

	wantRecorded := sumMetrics(future)
	gotRecorded := poreport.Metrics{}
	if summary.RecordedFuture != nil {
		gotRecorded = *summary.RecordedFuture
		assertDerivedMetrics(t, name+" summary recorded future", gotRecorded)
	}
	if got, want := metricsFields(gotRecorded), metricsFields(wantRecorded); got != want {
		t.Errorf("%s summary recorded future = %v; want the future period rows %v", name, got, want)
	}
	if summary.RecordedFuture == nil && len(future) > 0 {
		t.Errorf("%s summary omits recorded future evidence the snapshot supplies", name)
	}
	if summary.RecordedFuture != nil && len(future) == 0 {
		t.Errorf("%s summary invents recorded future evidence the snapshot does not supply", name)
	}

	switch summary.Mode {
	case poreport.ProjectionModeDay:
		if current.Status == poreport.ProjectionStatusAvailable {
			if summary.Projection.Status != poreport.ProjectionStatusAvailable ||
				summary.Projection.Remainder == nil {
				t.Errorf("%s day forecast = %s/%+v; want the available remainder",
					name, summary.Projection.Status, summary.Projection.Remainder)
				break
			}
			var low, base, high, capital, margin int64
			for _, bucket := range current.Buckets {
				low += bucket.AmountLowMinor
				base += bucket.AmountBaseMinor
				high += bucket.AmountHighMinor
				capital += bucket.CapitalMinor
				margin += bucket.MarginMinor
			}
			remainder := summary.Projection.Remainder
			if got, want := [5]int64{remainder.LowMinor, remainder.BaseMinor, remainder.HighMinor,
				remainder.CapitalMinor, remainder.MarginMinor}, [5]int64{low, base, high, capital, margin}; got != want {
				t.Errorf("%s day remainder = %v; want the supplied ghost bucket sum %v", name, got, want)
			}
			assertDerivedRatio(t, name+" summary remainder", "marginBps",
				remainder.MarginBps, remainder.MarginMinor, remainder.CapitalMinor)
			if remainder.SampleSize != current.Basis.Units {
				t.Errorf("%s remainder sample = %d; want the projection's %d elapsed days",
					name, remainder.SampleSize, current.Basis.Units)
			}
			if remainder.Source != poreport.SourceElapsedDays {
				t.Errorf("%s remainder source = %s; want %s", name, remainder.Source, poreport.SourceElapsedDays)
			}
		}
		assertMetricSums(t, name+" actual+recorded totals",
			[]poreport.Metrics{summary.Actual, gotRecorded}, snapshot.Totals)
		if current.Status == poreport.ProjectionStatusAvailable &&
			summary.Actual.PoCount != current.Basis.PoCount {
			t.Errorf("%s actual POs = %d; want the projection's elapsed sample of %d",
				name, summary.Actual.PoCount, current.Basis.PoCount)
		}
	case poreport.ProjectionModeMonth:
		if current.Status != poreport.ProjectionStatusAvailable {
			break
		}
		if current.CurrentMonth == nil {
			t.Fatalf("%s month projection is available without a current month", name)
		}
		if got, want := metricsFields(summary.Actual), metricsFields(current.CurrentMonth.Actual); got != want {
			t.Errorf("%s month-mode actual = %v; want the snapshot's month-to-date %v", name, got, want)
		}
		if summary.Projection.Status != poreport.ProjectionStatusAvailable ||
			summary.Projection.Remainder == nil {
			t.Fatalf("%s month forecast = %s/%+v; want the snapshot's own remainder",
				name, summary.Projection.Status, summary.Projection.Remainder)
		}
		got, want := *summary.Projection.Remainder, current.CurrentMonth.Remainder
		if got.LowMinor != want.LowMinor || got.BaseMinor != want.BaseMinor ||
			got.HighMinor != want.HighMinor || got.CapitalMinor != want.CapitalMinor ||
			got.MarginMinor != want.MarginMinor || got.SampleSize != want.SampleSize ||
			got.Source != want.Source || !sameOptionalTestInt64(got.MarginBps, want.MarginBps) {
			t.Errorf("%s month remainder = %+v; want the snapshot's own %+v", name, got, want)
		}
	}
}

func sameOptionalTestInt64(left, right *int64) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func TestFixtureMonthSummariesFootToTheirOwnEvidence(t *testing.T) {
	for _, tc := range []struct {
		name     string
		snapshot poreport.Report
	}{
		{"day with recorded future", dayMonthFixture(t)},
		{"current year", yearMonthFixture(t)},
		{"empty month", emptyMonthReport(t)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := ValidateSnapshot(tc.snapshot); err != nil {
				t.Fatalf("%s fixture does not validate: %v", tc.name, err)
			}
			assertMonthSummaryFootsToSnapshot(t, tc.name, tc.snapshot)
		})
	}
}

func distribute(total int64, weights []int64) []int64 {
	var sum int64
	for _, weight := range weights {
		sum += weight
	}
	out := make([]int64, len(weights))
	var assigned int64
	for index, weight := range weights {
		if index == len(weights)-1 {
			out[index] = total - assigned
			continue
		}
		part := total * weight / sum
		out[index] = part
		assigned += part
	}
	return out
}

func longReport(months int) poreport.Report {
	snapshot := sampleReport()
	snapshot.GeneratedAt = "2026-01-05T08:30:00Z"
	snapshot.AsOf = "2026-01-04"
	snapshot.Filter = poreport.Query{
		From: "2016-01-01", To: "2026-01-01", Bucket: poreport.BucketMonth,
		Category: poreport.CategoryAll, Currency: "IDR",
	}

	base := make([]poreport.Metrics, 0, months)
	for index := 0; index < months; index++ {
		base = append(base, poreport.Metrics{
			PoCount:       1,
			AmountMinor:   10_000_000,
			CostedMinor:   9_000_000,
			UncostedMinor: 1_000_000,
			CapitalMinor:  8_000_000,
			MarginMinor:   1_000_000,
		})
	}
	grid := fixtureGrid(base)

	periods := make([]poreport.Period, 0, months)
	for index, metrics := range base {
		date := time.Date(2016, time.January, 1, 0, 0, 0, 0, time.UTC).AddDate(0, index, 0)
		periods = append(periods, poreport.Period{
			PeriodStart: date.Format(time.DateOnly),
			Metrics:     fixtureMetrics(metrics.PoCount, grid[index]),
		})
	}
	snapshot.Periods = periods

	counts := distribute(int64(months), []int64{40, 30, 25, 15, 10})
	snapshot.Categories = fixtureCategories(grid, counts)
	snapshot.CategorySeries = fixtureCategorySeries(grid)

	totalCells := make([]fixtureCell, 0, len(grid)*len(fixtureCategoryCodes))
	for _, row := range grid {
		totalCells = append(totalCells, row...)
	}
	snapshot.Totals = fixtureMetrics(int64(months), totalCells)

	basis := poreport.ProjectionBasis{
		HistoryFrom: "2016-01-01", HistoryTo: "2026-01-01",
		CompleteMonths: months, PoCount: int64(months), AsOf: "2026-01-04",
	}
	monthly := make([]poreport.ProjectedBucket, 0, 12)
	for month := 1; month <= 12; month++ {
		monthly = append(monthly, poreport.ProjectedBucket{
			PeriodStart:     monthStart(2026, time.Month(month)),
			AmountLowMinor:  8_000_000,
			AmountBaseMinor: 10_000_000,
			AmountHighMinor: 13_000_000,
			CapitalMinor:    7_500_000,
			MarginMinor:     2_500_000,
			MarginBps:       fixtureRatio(2_500_000, 7_500_000),
			SampleSize:      6,
			Source:          poreport.SourceSameCalendarMonth,
		})
	}
	yearly := make([]poreport.ProjectedBucket, 0, 3)
	for year := 2026; year <= 2028; year++ {
		yearly = append(yearly, poreport.ProjectedBucket{
			PeriodStart:     monthStart(year, time.January),
			AmountLowMinor:  100_000_000,
			AmountBaseMinor: 120_000_000,
			AmountHighMinor: 150_000_000,
			CapitalMinor:    90_000_000,
			MarginMinor:     30_000_000,
			MarginBps:       fixtureRatio(30_000_000, 90_000_000),
			SampleSize:      12,
			Source:          poreport.SourceTrailingTwelveCompleteMonths,
		})
	}
	snapshot.Projection = poreport.Projection{
		Monthly: poreport.ProjectionSeries{
			Status:  poreport.ProjectionStatusAvailable,
			Method:  poreport.MethodMonthly,
			Basis:   basis,
			Buckets: monthly,
		},
		Yearly: poreport.ProjectionSeries{
			Status:  poreport.ProjectionStatusAvailable,
			Method:  poreport.MethodYearly,
			Basis:   basis,
			Buckets: yearly,
		},
	}
	snapshot.CurrentProjection = unavailableCurrentProjection(
		poreport.ProjectionModeNone, poreport.ReasonNotCurrentPeriod,
		poreport.MethodCurrentNone, poreport.CurrentProjectionBasis{AsOf: "2026-01-04"})
	return snapshot
}

func TestSampleReportFixtureValidates(t *testing.T) {
	if err := ValidateSnapshot(sampleReport()); err != nil {
		t.Fatalf("sample report does not validate: %v", err)
	}
	if err := ValidateSnapshot(unavailableProjectionReport()); err != nil {
		t.Fatalf("unavailable projection report does not validate: %v", err)
	}
	if err := ValidateSnapshot(dayReport()); err != nil {
		t.Fatalf("day report does not validate: %v", err)
	}
	if err := ValidateSnapshot(currentYearReport()); err != nil {
		t.Fatalf("current-year report does not validate: %v", err)
	}
	if err := ValidateSnapshot(unavailableCurrentReport()); err != nil {
		t.Fatalf("unavailable current projection report does not validate: %v", err)
	}
	if err := ValidateSnapshot(longReport(poreport.MaxPeriods)); err != nil {
		t.Fatalf("120-period report does not validate: %v", err)
	}
}

func sumMetrics(metrics []poreport.Metrics) poreport.Metrics {
	var total poreport.Metrics
	for _, row := range metrics {
		total.PoCount += row.PoCount
		total.AmountMinor += row.AmountMinor
		total.CostedMinor += row.CostedMinor
		total.UncostedMinor += row.UncostedMinor
		total.CapitalMinor += row.CapitalMinor
		total.MarginMinor += row.MarginMinor
	}
	return total
}

func metricsFields(metrics poreport.Metrics) [6]int64 {
	return [6]int64{
		metrics.PoCount, metrics.AmountMinor, metrics.CostedMinor,
		metrics.UncostedMinor, metrics.CapitalMinor, metrics.MarginMinor,
	}
}

func assertMetricSums(t *testing.T, name string, rows []poreport.Metrics, want poreport.Metrics) {
	t.Helper()
	got := sumMetrics(rows)
	if gotFields, wantFields := metricsFields(got), metricsFields(want); gotFields != wantFields {
		t.Errorf("%s rows foot to %v, want %v", name, gotFields, wantFields)
	}
}

func assertDerivedRatio(t *testing.T, name, ratio string, got *int64, numerator, denominator int64) {
	t.Helper()
	want, err := poreport.RatioBps(numerator, denominator)
	if err != nil {
		t.Fatalf("%s %s: RatioBps(%d, %d): %v", name, ratio, numerator, denominator, err)
	}
	if (got == nil) != (want == nil) {
		if want == nil {
			t.Errorf("%s %s = %v; want nil because the denominator %d is not positive", name, ratio, got, denominator)
		} else {
			t.Errorf("%s %s = nil; want %d from %d/%d", name, ratio, *want, numerator, denominator)
		}
		return
	}
	if got != nil && *got != *want {
		t.Errorf("%s %s = %d; want %d from %d/%d", name, ratio, *got, *want, numerator, denominator)
	}
}

func assertDerivedMetrics(t *testing.T, name string, metrics poreport.Metrics) {
	t.Helper()
	if got, want := metrics.AmountMinor, metrics.CostedMinor+metrics.UncostedMinor; got != want {
		t.Errorf("%s amount = %d; want costed+uncosted = %d", name, got, want)
	}
	if got, want := metrics.MarginMinor, metrics.CostedMinor-metrics.CapitalMinor; got != want {
		t.Errorf("%s margin = %d; want costed-capital = %d", name, got, want)
	}
	assertDerivedRatio(t, name, "marginBps", metrics.MarginBps, metrics.MarginMinor, metrics.CapitalMinor)
	assertDerivedRatio(t, name, "coverageBps", metrics.CoverageBps, metrics.CostedMinor, metrics.AmountMinor)
}

func TestFixtureRatiosAreDerivedFromMoney(t *testing.T) {
	for _, tc := range []struct {
		name     string
		snapshot poreport.Report
	}{
		{"sample", sampleReport()},
		{"day", dayReport()},
		{"currentYear", currentYearReport()},
		{"long120", longReport(poreport.MaxPeriods)},
		{"long1", longReport(1)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			assertDerivedMetrics(t, "totals", tc.snapshot.Totals)
			for _, period := range tc.snapshot.Periods {
				assertDerivedMetrics(t, "period "+period.PeriodStart, period.Metrics)
			}
			for _, category := range tc.snapshot.Categories {
				assertDerivedMetrics(t, "category "+category.BusinessCategory, category.Metrics)
			}
			for _, series := range []poreport.ProjectionSeries{
				tc.snapshot.Projection.Monthly,
				tc.snapshot.Projection.Yearly,
			} {
				for _, bucket := range series.Buckets {
					assertDerivedRatio(t, "projection "+bucket.PeriodStart, "marginBps",
						bucket.MarginBps, bucket.MarginMinor, bucket.CapitalMinor)
					if got, want := bucket.MarginMinor, bucket.AmountBaseMinor-bucket.CapitalMinor; got != want {
						t.Errorf("projection %s margin = %d; want base-capital = %d", bucket.PeriodStart, got, want)
					}
				}
			}
			current := tc.snapshot.CurrentProjection
			for _, bucket := range current.Buckets {
				assertDerivedRatio(t, "current projection "+bucket.PeriodStart, "marginBps",
					bucket.MarginBps, bucket.MarginMinor, bucket.CapitalMinor)
				if got, want := bucket.MarginMinor, bucket.AmountBaseMinor-bucket.CapitalMinor; got != want {
					t.Errorf("current projection %s margin = %d; want base-capital = %d",
						bucket.PeriodStart, got, want)
				}
			}
			if current.CurrentMonth != nil {
				remainder := current.CurrentMonth.Remainder
				assertDerivedRatio(t, "current month remainder", "marginBps",
					remainder.MarginBps, remainder.MarginMinor, remainder.CapitalMinor)
				if got, want := remainder.MarginMinor, remainder.BaseMinor-remainder.CapitalMinor; got != want {
					t.Errorf("current month remainder margin = %d; want base-capital = %d", got, want)
				}
			}

			periodMetrics := make([]poreport.Metrics, 0, len(tc.snapshot.Periods))
			for _, period := range tc.snapshot.Periods {
				periodMetrics = append(periodMetrics, period.Metrics)
			}
			grid := fixtureGrid(periodMetrics)
			want := fixtureCategorySeries(grid)
			if len(tc.snapshot.CategorySeries) != len(want) {
				t.Fatalf("category series count = %d; want %d from the money grid",
					len(tc.snapshot.CategorySeries), len(want))
			}
			for index := range want {
				gotSeries, wantSeries := tc.snapshot.CategorySeries[index], want[index]
				if gotSeries.BusinessCategory != wantSeries.BusinessCategory {
					t.Fatalf("category series %d = %s; want %s",
						index, gotSeries.BusinessCategory, wantSeries.BusinessCategory)
				}
				if len(gotSeries.MarginBps) != len(wantSeries.MarginBps) {
					t.Fatalf("%s series has %d points; want %d",
						gotSeries.BusinessCategory, len(gotSeries.MarginBps), len(wantSeries.MarginBps))
				}
				categoryIndex := -1
				for candidate, code := range fixtureCategoryCodes {
					if code == gotSeries.BusinessCategory {
						categoryIndex = candidate
					}
				}
				if categoryIndex < 0 {
					t.Fatalf("series names unknown category %s", gotSeries.BusinessCategory)
				}
				for point := range wantSeries.MarginBps {
					cell := grid[point][categoryIndex]
					assertDerivedRatio(t,
						"series "+gotSeries.BusinessCategory+" "+tc.snapshot.Periods[point].PeriodStart,
						"marginBps", gotSeries.MarginBps[point], cell.margin, cell.capital)
					wantPoint, gotPoint := wantSeries.MarginBps[point], gotSeries.MarginBps[point]
					if (wantPoint == nil) != (gotPoint == nil) ||
						(wantPoint != nil && *wantPoint != *gotPoint) {
						t.Errorf("%s series %d = %v; want %v from the money grid",
							gotSeries.BusinessCategory, point, gotPoint, wantPoint)
					}
				}
			}
		})
	}
}

func TestFixturesFoot(t *testing.T) {
	for _, tc := range []struct {
		name     string
		snapshot poreport.Report
	}{
		{"sample", sampleReport()},
		{"day", dayReport()},
		{"currentYear", currentYearReport()},
		{"long120", longReport(poreport.MaxPeriods)},
		{"long1", longReport(1)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			periodMetrics := make([]poreport.Metrics, 0, len(tc.snapshot.Periods))
			for _, period := range tc.snapshot.Periods {
				periodMetrics = append(periodMetrics, period.Metrics)
			}
			categoryMetrics := make([]poreport.Metrics, 0, len(tc.snapshot.Categories))
			for _, category := range tc.snapshot.Categories {
				categoryMetrics = append(categoryMetrics, category.Metrics)
			}
			assertMetricSums(t, "period", periodMetrics, tc.snapshot.Totals)
			assertMetricSums(t, "category", categoryMetrics, tc.snapshot.Totals)
		})
	}
}
