package poreport

import "errors"

const MaxPeriods = 120

const MaxDayPeriods = 31

const MaxExactMinor int64 = 1<<53 - 1

var (
	ErrInvalid         = errors.New("purchase order report query is invalid")
	ErrRangeTooLarge   = errors.New("purchase order report range exceeds the period cap")
	ErrValueOutOfRange = errors.New("purchase order report value is outside the exact range")
)

const (
	BucketDay     = "day"
	BucketMonth   = "month"
	BucketQuarter = "quarter"
	BucketYear    = "year"

	CategoryAll           = "all"
	CategoryFm            = "FM"
	CategoryFab           = "FAB"
	CategorySupplyGeneral = "SUPPLY_GEN"
	CategoryOthers        = "OTHERS"
	CategoryUnassigned    = "UNASSIGNED"
)

const (
	ProjectionStatusAvailable   = "available"
	ProjectionStatusUnavailable = "unavailable"
)

const (
	ReasonNoDataInRange       = "no_data_in_range"
	ReasonInsufficientHistory = "insufficient_history"
	ReasonIncompleteCostBasis = "incomplete_cost_basis"
	ReasonValueOutOfRange     = "value_out_of_range"
	ReasonNotCurrentPeriod    = "not_current_period"
	ReasonNoData              = "no_data"
	ReasonInsufficientDays    = "insufficient_days"
	ReasonInsufficientMonths  = "insufficient_months"
	ReasonInvalidQuery        = "invalid_query"
)

const (
	ProjectionModeDay   = "day"
	ProjectionModeMonth = "month"
	ProjectionModeNone  = "none"
)

const (
	SourceSameCalendarMonth            = "same_calendar_month"
	SourceTrailingThreeCompleteMonths  = "trailing_three_complete_months"
	SourceTrailingTwelveCompleteMonths = "trailing_twelve_complete_months"
	SourceElapsedDays                  = "elapsed_days"
	SourceTrailingCompleteMonths       = "trailing_complete_months"
)

const (
	MethodMonthly      = "Median of the same calendar month across complete history; P25-P75 range (min-max under four observations), trailing three complete months when that calendar month has no history."
	MethodYearly       = "The last twelve complete months held flat; P25-P75 range of rolling twelve-month totals, widened only to include the base."
	MethodCurrentDay   = "Elapsed-day average of the current month; P25-P75 range of elapsed daily totals (min-max under four observations)."
	MethodCurrentMonth = "Median of the complete months in trailing history; P25-P75 range of their monthly totals. The current month's remainder uses the elapsed-day average."
	MethodCurrentNone  = "The report range is not exactly the current calendar month or year; no current-period projection is computed."
)

type Query struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Bucket   string `json:"bucket"`
	Category string `json:"category"`
	Currency string `json:"currency"`
}

type Metrics struct {
	PoCount           int64  `json:"poCount"`
	AmountMinor       int64  `json:"amountMinor"`
	CostedMinor       int64  `json:"costedMinor"`
	UncostedMinor     int64  `json:"uncostedMinor"`
	ExtraExpenseMinor int64  `json:"extraExpenseMinor"`
	CapitalMinor      int64  `json:"capitalMinor"`
	MarginMinor       int64  `json:"marginMinor"`
	MarginBps         *int64 `json:"marginBps"`
	CoverageBps       *int64 `json:"coverageBps"`
}

type Company struct {
	Name    string `json:"name"`
	Address string `json:"address"`
}

type Population struct {
	AvailableCurrencies           []string `json:"availableCurrencies"`
	HasUnassigned                 bool     `json:"hasUnassigned"`
	SourceMissingPoCount          int64    `json:"sourceMissingPoCount"`
	UnallocatedPoCount            int64    `json:"unallocatedPoCount"`
	LegacyFallbackPoCount         int64    `json:"legacyFallbackPoCount"`
	ExpiredUnclosedQuotationCount int64    `json:"expiredUnclosedQuotationCount"`
}

type Period struct {
	PeriodStart string `json:"periodStart"`
	Partial     bool   `json:"partial"`
	InProgress  bool   `json:"inProgress"`
	Metrics
}

type Category struct {
	BusinessCategory string `json:"businessCategory"`
	Label            string `json:"label"`
	Metrics
}

type CategorySeries struct {
	BusinessCategory string   `json:"businessCategory"`
	MarginBps        []*int64 `json:"marginBps"`
}

type Note struct {
	Code string `json:"code"`
	Text string `json:"text"`
}

type PipelineSummary struct {
	UnsoldAmountMinor          int64 `json:"unsoldAmountMinor"`
	UnsoldMarginMinor          int64 `json:"unsoldMarginMinor"`
	ExpiredUnboughtAmountMinor int64 `json:"expiredUnboughtAmountMinor"`
	ExpiredUnboughtMarginMinor int64 `json:"expiredUnboughtMarginMinor"`
	FulfillmentBps             int64 `json:"fulfillmentBps"`
}

type VarianceSummary struct {
	QuantityExtraIncomeAmountMinor int64 `json:"quantityExtraIncomeAmountMinor"`
	QuantityExtraIncomeMarginMinor int64 `json:"quantityExtraIncomeMarginMinor"`
	UnsoldAmountMinor              int64 `json:"unsoldAmountMinor"`
	UnsoldMarginMinor              int64 `json:"unsoldMarginMinor"`
	ClosedLossAmountMinor          int64 `json:"closedLossAmountMinor"`
	ClosedLossMarginMinor          int64 `json:"closedLossMarginMinor"`
	PriceExtraIncomeMinor          int64 `json:"priceExtraIncomeMinor"`
	PriceLossMinor                 int64 `json:"priceLossMinor"`
	NetRealizedVarianceAmountMinor int64 `json:"netRealizedVarianceAmountMinor"`
	NetRealizedVarianceMarginMinor int64 `json:"netRealizedVarianceMarginMinor"`
}

type Report struct {
	GeneratedAt       string            `json:"generatedAt"`
	AsOf              string            `json:"asOf"`
	Filter            Query             `json:"filter"`
	Company           Company           `json:"company"`
	Population        Population        `json:"population"`
	Totals            Metrics           `json:"totals"`
	Pipeline          PipelineSummary   `json:"pipeline"`
	Variance          VarianceSummary   `json:"variance"`
	Periods           []Period          `json:"periods"`
	Categories        []Category        `json:"categories"`
	CategorySeries    []CategorySeries  `json:"categorySeries"`
	Projection        Projection        `json:"projection"`
	CurrentProjection CurrentProjection `json:"currentProjection"`
	MonthSummary      *MonthSummary     `json:"monthSummary,omitempty"`
	Notes             []Note            `json:"notes"`
}

type Projection struct {
	Monthly ProjectionSeries `json:"monthly"`
	Yearly  ProjectionSeries `json:"yearly"`
}

type ProjectionSeries struct {
	Status  string            `json:"status"`
	Reason  string            `json:"reason,omitempty"`
	Method  string            `json:"method"`
	Basis   ProjectionBasis   `json:"basis"`
	Buckets []ProjectedBucket `json:"buckets"`
}

type ProjectionBasis struct {
	HistoryFrom    string `json:"historyFrom"`
	HistoryTo      string `json:"historyTo"`
	CompleteMonths int    `json:"completeMonths"`
	PoCount        int64  `json:"poCount"`
	AsOf           string `json:"asOf"`
}

type ProjectedBucket struct {
	PeriodStart     string `json:"periodStart"`
	AmountLowMinor  int64  `json:"amountLowMinor"`
	AmountBaseMinor int64  `json:"amountBaseMinor"`
	AmountHighMinor int64  `json:"amountHighMinor"`
	CapitalMinor    int64  `json:"capitalMinor"`
	MarginMinor     int64  `json:"marginMinor"`
	MarginBps       *int64 `json:"marginBps"`
	SampleSize      int    `json:"sampleSize"`
	Source          string `json:"source"`
}

type HistoryMonth struct {
	MonthStart string `json:"monthStart"`
	Metrics
}

type HistoryDay struct {
	Date string `json:"date"`
	Metrics
}

type CurrentProjection struct {
	Mode         string                  `json:"mode"`
	Status       string                  `json:"status"`
	Reason       string                  `json:"reason,omitempty"`
	Method       string                  `json:"method"`
	Basis        CurrentProjectionBasis  `json:"basis"`
	Buckets      []ProjectedBucket       `json:"buckets"`
	CurrentMonth *CurrentMonthProjection `json:"currentMonth,omitempty"`
}

type CurrentProjectionBasis struct {
	From    string `json:"from"`
	To      string `json:"to"`
	Units   int    `json:"units"`
	PoCount int64  `json:"poCount"`
	AsOf    string `json:"asOf"`
}

type CurrentMonthProjection struct {
	Actual    Metrics                    `json:"actual"`
	Remainder CurrentProjectionRemainder `json:"remainder"`
}

type CurrentProjectionRemainder struct {
	LowMinor     int64  `json:"low"`
	BaseMinor    int64  `json:"base"`
	HighMinor    int64  `json:"high"`
	CapitalMinor int64  `json:"capital"`
	MarginMinor  int64  `json:"margin"`
	MarginBps    *int64 `json:"marginBps"`
	SampleSize   int    `json:"sampleSize"`
	Source       string `json:"source"`
}

type MonthSummary struct {
	Month          string                 `json:"month"`
	From           string                 `json:"from"`
	To             string                 `json:"to"`
	AsOf           string                 `json:"asOf"`
	Mode           string                 `json:"mode"`
	Actual         Metrics                `json:"actual"`
	RecordedFuture *Metrics               `json:"recordedFuture,omitempty"`
	Projection     MonthSummaryProjection `json:"projection"`
}

type MonthSummaryProjection struct {
	Status    string                      `json:"status"`
	Reason    string                      `json:"reason,omitempty"`
	Method    string                      `json:"method"`
	Remainder *CurrentProjectionRemainder `json:"remainder,omitempty"`
}
