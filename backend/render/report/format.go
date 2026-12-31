package report

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"vera-app/backend/currency"
	"vera-app/backend/poreport"
)

var categoryLabels = map[string]string{
	poreport.CategoryFm:            "Facility Management",
	poreport.CategoryFab:           "Fabrication",
	poreport.CategorySupplyGeneral: "Goods Supply & General",
	poreport.CategoryOthers:        "Others",
	poreport.CategoryUnassigned:    "Unassigned",
}

func categoryLabel(code string) string {
	if code == "" || code == poreport.CategoryAll {
		return "All categories"
	}
	if label, ok := categoryLabels[code]; ok {
		return label
	}
	return code
}

func categoryRowLabel(code, label string) string {
	if strings.TrimSpace(label) == "" {
		label = categoryLabel(code)
	}
	if code == "" {
		return label
	}
	return label + " (" + code + ")"
}

func categoryFilterLabel(code string) string {
	if code == "" || code == poreport.CategoryAll {
		return "All categories (all)"
	}
	return categoryLabel(code) + " (" + code + ")"
}

func bucketLabel(bucket string) string {
	switch bucket {
	case poreport.BucketDay:
		return "Daily"
	case poreport.BucketMonth:
		return "Monthly"
	case poreport.BucketQuarter:
		return "Quarterly"
	case poreport.BucketYear:
		return "Yearly"
	default:
		return bucket
	}
}

func projectionReasonLabel(reason string) string {
	switch reason {
	case poreport.ReasonNoDataInRange:
		return "No completed purchase orders in the selected range, so there is nothing to forecast."
	case poreport.ReasonInsufficientHistory:
		return "Not enough complete history: the monthly forecast needs six complete months and six POs; the yearly forecast needs twelve complete months."
	case poreport.ReasonNoData:
		return "No purchase orders in the current period yet, so there is nothing to project."
	case poreport.ReasonInsufficientDays:
		return "Not enough elapsed days: the current month needs five elapsed days and three purchase orders."
	case poreport.ReasonInsufficientMonths:
		return "Not enough complete months: the current year needs three complete months and five purchase orders."
	case poreport.ReasonIncompleteCostBasis:
		return "The history is not fully costed, so no margin-bearing projection is produced. Uncosted amount is never treated as profit."
	case poreport.ReasonValueOutOfRange:
		return "The forecast cannot be named exactly, so it is withheld rather than rounded."
	case poreport.ReasonNotCurrentPeriod:
		return "This range is not the current month or year. A projection applies to the current month or year."
	case poreport.ReasonInvalidQuery:
		return "The report query was invalid, so no projection is produced."
	default:
		if strings.TrimSpace(reason) == "" {
			return "No projection is available."
		}
		return reason
	}
}

func projectionSourceLabel(source string) string {
	switch source {
	case poreport.SourceSameCalendarMonth:
		return "Same calendar month across complete history"
	case poreport.SourceTrailingThreeCompleteMonths:
		return "Trailing three complete months"
	case poreport.SourceTrailingTwelveCompleteMonths:
		return "Trailing twelve complete months"
	case poreport.SourceElapsedDays:
		return "Elapsed days of the current month"
	case poreport.SourceTrailingCompleteMonths:
		return "Trailing complete months"
	default:
		return source
	}
}

func projectionStatusLabel(status string) string {
	if status == poreport.ProjectionStatusAvailable {
		return "Available"
	}
	return "Unavailable"
}

func formatMoney(code string, minor int64) string {
	negative := minor < 0
	magnitude := uint64(minor)
	if negative {
		magnitude = uint64(-minor)
	}
	bare := currency.FormatAmount(code, magnitude)
	if negative {
		bare = "-" + bare
	}
	return currency.Decorate(code, bare)
}

const trueMinus = "\u2212"

func formatSignedMoney(code string, minor int64) string {
	if minor >= 0 {
		return formatMoney(code, minor)
	}
	return trueMinus + currency.Decorate(code, currency.FormatAmount(code, uint64(-(minor+1))+1))
}

func formatSignedPct(bps *int64) string {
	if bps != nil && *bps < 0 {
		return trueMinus + formatPct(intPtr(-*bps))
	}
	return formatPct(bps)
}

func formatCount(value int64) string {
	negative := value < 0
	magnitude := value
	if negative {
		magnitude = -magnitude
	}
	digits := strconv.FormatInt(magnitude, 10)
	if len(digits) <= 3 {
		if negative {
			return "-" + digits
		}
		return digits
	}
	var parts []string
	for len(digits) > 3 {
		parts = append([]string{digits[len(digits)-3:]}, parts...)
		digits = digits[:len(digits)-3]
	}
	parts = append([]string{digits}, parts...)
	grouped := strings.Join(parts, ",")
	if negative {
		return "-" + grouped
	}
	return grouped
}

func formatPct(bps *int64) string {
	if bps == nil {
		return "-"
	}
	value := *bps
	negative := value < 0
	magnitude := value
	if negative {
		magnitude = -magnitude
	}
	whole := magnitude / 100
	fraction := magnitude % 100
	sign := ""
	if negative {
		sign = "-"
	}
	return fmt.Sprintf("%s%d.%02d%%", sign, whole, fraction)
}

func compactMoney(code string, value float64) string {
	info, ok := currency.Lookup(code)
	if ok && info.Exponent > 0 {
		value /= math.Pow10(info.Exponent)
	}
	negative := value < 0
	if negative {
		value = -value
	}
	prefix, suffix := currency.Affixes(code)
	bare := compactNumber(value)
	if negative {
		return trueMinus + prefix + bare + suffix
	}
	return prefix + bare + suffix
}

func compactNumber(value float64) string {
	units := []struct {
		divisor float64
		suffix  string
	}{
		{1e18, "E"},
		{1e15, "P"},
		{1e12, "T"},
		{1e9, "B"},
		{1e6, "M"},
		{1e3, "K"},
	}
	for _, unit := range units {
		if value >= unit.divisor {
			return trimDecimal(value/unit.divisor) + unit.suffix
		}
	}
	return trimDecimal(value)
}

func trimDecimal(value float64) string {
	text := strconv.FormatFloat(value, 'f', 1, 64)
	return strings.TrimSuffix(text, ".0")
}

func periodLabel(periodStart, bucket string) string {
	date, err := time.Parse(time.DateOnly, periodStart)
	if err != nil {
		return periodStart
	}
	switch bucket {
	case poreport.BucketDay:
		return date.Format("2 Jan")
	case poreport.BucketMonth:
		return date.Format("Jan 06")
	case poreport.BucketQuarter:
		return fmt.Sprintf("Q%d %02d", (int(date.Month())-1)/3+1, date.Year()%100)
	case poreport.BucketYear:
		return fmt.Sprintf("%d", date.Year())
	default:
		return periodStart
	}
}

func periodTableLabel(periodStart, bucket string) string {
	date, err := time.Parse(time.DateOnly, periodStart)
	if err != nil {
		return periodStart
	}
	switch bucket {
	case poreport.BucketDay:
		return date.Format("2 Jan 2006")
	case poreport.BucketMonth:
		return date.Format("Jan 2006")
	case poreport.BucketQuarter:
		return fmt.Sprintf("Q%d %d", (int(date.Month())-1)/3+1, date.Year())
	case poreport.BucketYear:
		return fmt.Sprintf("%d", date.Year())
	default:
		return periodStart
	}
}

func humanDate(value string) string {
	date, err := time.Parse(time.DateOnly, value)
	if err != nil {
		return value
	}
	return date.Format("2 Jan 2006")
}

func monthYear(value string) string {
	date, err := time.Parse(time.DateOnly, value)
	if err != nil {
		return ""
	}
	return date.Format("January 2006")
}

func yearLabel(value string) string {
	date, err := time.Parse(time.DateOnly, value)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%d", date.Year())
}

func plural(count int, singular, plural string) string {
	if count == 1 {
		return singular
	}
	return plural
}

func periodMarker(period poreport.Period) string {
	switch {
	case period.InProgress:
		return "IP"
	case period.Partial:
		return "P"
	default:
		return ""
	}
}

func generatedLabel(value string) string {
	if date, err := time.Parse(time.RFC3339, value); err == nil {
		return date.UTC().Format("02 Jan 2006 15:04:05 UTC")
	}
	return value
}

func fittedSize(measure func(string, float64, bool) float64, text string, maxWidth, preferred, minimum float64, bold bool) float64 {
	size := preferred
	for size > minimum && measure(text, size, bold) > maxWidth {
		size -= 0.25
	}
	if size < minimum {
		size = minimum
	}
	return size
}
