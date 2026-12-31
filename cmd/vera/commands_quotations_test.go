package main

import (
	"bytes"
	"strings"
	"testing"

	"vera-app/backend"
)

func TestPrintInternalTotalsLabelsTheDiscountLinesCorrectly(t *testing.T) {
	var out, errOut bytes.Buffer
	a := newApp(&out, &errOut)

	internal := backend.InternalBreakdown{
		DisplayOriginalSubtotal:     "7.580.000",
		DisplayMarginalizedSubtotal: "7.580.000",
		DisplayRowDiscountTotal:     "620.000",
		DisplayMarginalizedDiscount: "31.500",
		DisplayOriginalDiscount:     "0",
		DisplayGrand:                "7.548.500",
		DisplayMarginalizedAfterTax: "7.548.500",
		DisplayProfit:               "500.000",
	}

	a.printInternalTotals(internal)

	got := out.String()
	if !strings.Contains(got, "Row discounts") || !strings.Contains(got, "Whole-quotation discount") {
		t.Fatalf("the internal totals table is missing the discount lines:\n%s", got)
	}

	assertLabelEndsIn(t, got, "Row discounts", "620.000")
	assertLabelEndsIn(t, got, "Whole-quotation discount", "31.500")
}

func assertLabelEndsIn(t *testing.T, table, label, value string) {
	t.Helper()
	for _, line := range strings.Split(table, "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, label) {
			continue
		}
		if strings.HasSuffix(trimmed, value) {
			return
		}
		t.Errorf("%q prints %q; want its value column to be %q", label, trimmed, value)
		return
	}
	t.Errorf("the internal totals table has no line beginning with %q", label)
}
