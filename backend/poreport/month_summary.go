package poreport

import (
	"errors"
	"fmt"
	"math/big"
	"time"
)

func BuildMonthSummary(
	periods []Period,
	daily []HistoryDay,
	current CurrentProjection,
	query Query,
	asOf time.Time,
	dailyOutOfRange bool,
) (*MonthSummary, error) {
	if dailyOutOfRange {
		return nil, nil
	}
	normalized, err := NormalizeQuery(query)
	if err != nil {
		return nil, fmt.Errorf("current month summary query: %w", err)
	}
	asOfDate := companyDate(asOf)
	monthStart := firstOfMonth(asOfDate)
	monthEnd := firstOfNextMonth(asOfDate)
	if !summaryScopeMatches(normalized, current.Mode, asOfDate, monthStart) {
		return nil, nil
	}

	day := buildDaySample(daily, asOfDate)
	if day.elapsed <= 0 {
		return nil, nil
	}
	actual, err := currentMetrics(day.poCount, day.amount, day.costed, day.capital, day.extra)
	if err != nil {
		return nil, fmt.Errorf("current month actual: %w", err)
	}

	var recorded *Metrics
	if current.Mode == ProjectionModeDay {
		recorded, err = futureDayMetrics(periods, asOfDate, monthStart, monthEnd)
	} else {
		recorded, err = recordedDifference(periods, monthStart, actual)
	}
	if err != nil {
		return nil, err
	}

	projection := MonthSummaryProjection{
		Status: current.Status,
		Reason: current.Reason,
		Method: current.Method,
	}
	switch current.Status {
	case ProjectionStatusAvailable:
		if current.Mode == ProjectionModeDay {
			remainder, err := sumDailyBuckets(current)
			switch {
			case errors.Is(err, ErrValueOutOfRange):
				projection = MonthSummaryProjection{
					Status: ProjectionStatusUnavailable,
					Reason: ReasonValueOutOfRange,
					Method: current.Method,
				}
			case err != nil:
				return nil, err
			default:
				projection.Remainder = remainder
			}
		} else {
			if current.CurrentMonth == nil {
				return nil, fmt.Errorf("%w: month projection is available without a current month", ErrInvalid)
			}
			remainder := current.CurrentMonth.Remainder
			projection.Remainder = &remainder
		}
	case ProjectionStatusUnavailable:
	default:
		return nil, fmt.Errorf("%w: current projection status %q", ErrInvalid, current.Status)
	}

	return &MonthSummary{
		Month:          monthStart.Format("2006-01"),
		From:           monthStart.Format(reportDateLayout),
		To:             monthEnd.Format(reportDateLayout),
		AsOf:           asOfDate.Format(reportDateLayout),
		Mode:           current.Mode,
		Actual:         actual,
		RecordedFuture: recorded,
		Projection:     projection,
	}, nil
}

func summaryScopeMatches(query Query, mode string, asOfDate, monthStart time.Time) bool {
	if mode == ProjectionModeDay {
		return query.Bucket == BucketDay &&
			query.From == monthStart.Format(reportDateLayout) &&
			query.To == firstOfNextMonth(asOfDate).Format(reportDateLayout)
	}
	if mode == ProjectionModeMonth {
		yearStart := time.Date(asOfDate.Year(), time.January, 1, 0, 0, 0, 0, time.UTC)
		return query.Bucket == BucketMonth &&
			query.From == yearStart.Format(reportDateLayout) &&
			query.To == yearStart.AddDate(1, 0, 0).Format(reportDateLayout)
	}
	return false
}

func futureDayMetrics(periods []Period, asOfDate, monthStart, monthEnd time.Time) (*Metrics, error) {
	var count, amount, costed, extra, capital int64
	has := false
	for _, period := range periods {
		start, err := time.Parse(reportDateLayout, period.PeriodStart)
		if err != nil || start.Format(reportDateLayout) != period.PeriodStart {
			return nil, fmt.Errorf("%w: period start %q", ErrInvalid, period.PeriodStart)
		}
		if !start.After(asOfDate) || start.Before(monthStart) || !start.Before(monthEnd) {
			continue
		}
		if period.PoCount == 0 && period.AmountMinor == 0 &&
			period.CostedMinor == 0 && period.ExtraExpenseMinor == 0 &&
			period.CapitalMinor == 0 {
			continue
		}
		has = true
		if count, err = addExact(count, period.PoCount); err != nil {
			return nil, fmt.Errorf("recorded future PO count: %w", err)
		}
		if amount, err = addExact(amount, period.AmountMinor); err != nil {
			return nil, fmt.Errorf("recorded future amount: %w", err)
		}
		if costed, err = addExact(costed, period.CostedMinor); err != nil {
			return nil, fmt.Errorf("recorded future costed amount: %w", err)
		}
		if extra, err = addExact(extra, period.ExtraExpenseMinor); err != nil {
			return nil, fmt.Errorf("recorded future extra expense: %w", err)
		}
		if capital, err = addExact(capital, period.CapitalMinor); err != nil {
			return nil, fmt.Errorf("recorded future capital: %w", err)
		}
	}
	if !has {
		return nil, nil
	}
	metrics, err := currentMetrics(count, amount, costed, capital, extra)
	if err != nil {
		return nil, fmt.Errorf("recorded future metrics: %w", err)
	}
	return &metrics, nil
}

func recordedDifference(periods []Period, monthStart time.Time, actual Metrics) (*Metrics, error) {
	start := monthStart.Format(reportDateLayout)
	var raw *Metrics
	for index := range periods {
		if periods[index].PeriodStart == start {
			metrics := periods[index].Metrics
			raw = &metrics
			break
		}
	}
	if raw == nil {
		return nil, nil
	}
	count, err := subtractExact(raw.PoCount, actual.PoCount)
	if err != nil {
		return nil, fmt.Errorf("recorded future PO count: %w", err)
	}
	amount, err := subtractExact(raw.AmountMinor, actual.AmountMinor)
	if err != nil {
		return nil, fmt.Errorf("recorded future amount: %w", err)
	}
	costed, err := subtractExact(raw.CostedMinor, actual.CostedMinor)
	if err != nil {
		return nil, fmt.Errorf("recorded future costed amount: %w", err)
	}
	extra, err := subtractExact(raw.ExtraExpenseMinor, actual.ExtraExpenseMinor)
	if err != nil {
		return nil, fmt.Errorf("recorded future extra expense: %w", err)
	}
	capital, err := subtractExact(raw.CapitalMinor, actual.CapitalMinor)
	if err != nil {
		return nil, fmt.Errorf("recorded future capital: %w", err)
	}
	if count == 0 && amount == 0 && costed == 0 && extra == 0 && capital == 0 {
		return nil, nil
	}
	metrics, err := currentMetrics(count, amount, costed, capital, extra)
	if err != nil {
		return nil, fmt.Errorf("recorded future metrics: %w", err)
	}
	return &metrics, nil
}

func sumDailyBuckets(current CurrentProjection) (*CurrentProjectionRemainder, error) {
	var low, base, high, capital, margin int64
	for _, bucket := range current.Buckets {
		var err error
		if low, err = addExact(low, bucket.AmountLowMinor); err != nil {
			return nil, fmt.Errorf("remainder low: %w", err)
		}
		if base, err = addExact(base, bucket.AmountBaseMinor); err != nil {
			return nil, fmt.Errorf("remainder base: %w", err)
		}
		if high, err = addExact(high, bucket.AmountHighMinor); err != nil {
			return nil, fmt.Errorf("remainder high: %w", err)
		}
		if capital, err = addExact(capital, bucket.CapitalMinor); err != nil {
			return nil, fmt.Errorf("remainder capital: %w", err)
		}
		if margin, err = addExact(margin, bucket.MarginMinor); err != nil {
			return nil, fmt.Errorf("remainder margin: %w", err)
		}
	}
	marginBps, err := RatioBps(margin, capital)
	if err != nil {
		return nil, fmt.Errorf("remainder margin percentage: %w", err)
	}
	return &CurrentProjectionRemainder{
		LowMinor:     low,
		BaseMinor:    base,
		HighMinor:    high,
		CapitalMinor: capital,
		MarginMinor:  margin,
		MarginBps:    marginBps,
		SampleSize:   current.Basis.Units,
		Source:       SourceElapsedDays,
	}, nil
}

func addExact(left, right int64) (int64, error) {
	return exactInt64(new(big.Int).Add(big.NewInt(left), big.NewInt(right)))
}
