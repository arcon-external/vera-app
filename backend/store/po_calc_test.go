package store

import (
	"errors"
	"reflect"
	"strings"
	"testing"
)

func line(qtyScaled, unitPrice int64) PurchaseOrderCalcLine {
	return PurchaseOrderCalcLine{QuantityScaled: qtyScaled, UnitPriceMinor: unitPrice}
}

func discountedLine(qtyScaled, unitPrice int64, percent int16) PurchaseOrderCalcLine {
	return PurchaseOrderCalcLine{
		QuantityScaled:  qtyScaled,
		UnitPriceMinor:  unitPrice,
		DiscountEnabled: true,
		DiscountPercent: percent,
	}
}

func TestPurchaseOrderLineGrossRoundsHalfUpAwayFromZero(t *testing.T) {
	cases := []struct {
		name     string
		qty      int64
		price    int64
		want     int64
		wantName string
	}{
		{"half a minor unit rounds up", 5000, 1, 1, "0.5 -> 1"},
		{"just below half rounds down", 1666, 3, 0, "0.4998 -> 0"},
		{"just above half rounds up", 1667, 3, 1, "0.5001 -> 1"},
		{"four nines rounds up", 13333, 3, 4, "3.9999 -> 4"},
		{"a fraction below the half rounds down", 12345, 100, 123, "123.45 -> 123"},
		{"an exact product keeps its value", 25000, 125050, 312625, "2.5 x 125050"},
		{"a whole quantity is unit price times quantity", 30000, 500, 1500, "3 x 500"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			calculation, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
				Lines: []PurchaseOrderCalcLine{line(testCase.qty, testCase.price)},
			})
			if err != nil {
				t.Fatalf("calculate: %v", err)
			}
			if got := calculation.Lines[0].GrossMinor; got != testCase.want {
				t.Errorf("%s: gross = %d; want %d", testCase.wantName, got, testCase.want)
			}
		})
	}
}

func TestPurchaseOrderDiscountsTruncateLikeTheQuotation(t *testing.T) {
	calculation, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
		Lines: []PurchaseOrderCalcLine{discountedLine(10000, 101, 50)},
	})
	if err != nil {
		t.Fatalf("calculate row discount: %v", err)
	}
	row := calculation.Lines[0]
	if row.GrossMinor != 101 || row.DiscountMinor != 50 || row.NetMinor != 51 {
		t.Errorf("row = gross %d / discount %d / net %d; want 101/50/51",
			row.GrossMinor, row.DiscountMinor, row.NetMinor)
	}
	if calculation.SubtotalMinor != 51 || calculation.DiscountMinor != 0 ||
		calculation.GrandTotalMinor != 51 {
		t.Errorf("totals = subtotal %d / po discount %d / grand %d; want 51/0/51",
			calculation.SubtotalMinor, calculation.DiscountMinor, calculation.GrandTotalMinor)
	}

	disabled := discountedLine(10000, 101, 50)
	disabled.DiscountEnabled = false
	ignored, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
		Lines: []PurchaseOrderCalcLine{disabled},
	})
	if err != nil {
		t.Fatalf("calculate disabled discount: %v", err)
	}
	if ignored.Lines[0].DiscountMinor != 0 || ignored.Lines[0].NetMinor != 101 {
		t.Errorf("disabled row discount was applied: %+v", ignored.Lines[0])
	}
}

func TestPurchaseOrderTaxIsOnTheDiscountedSubtotalAndStaysSeparate(t *testing.T) {
	calculation, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
		Lines:  []PurchaseOrderCalcLine{discountedLine(10000, 1000, 10)},
		PpnBps: 1100,
	})
	if err != nil {
		t.Fatalf("calculate: %v", err)
	}
	if calculation.PpnBps != 1100 || calculation.PpnMinor != 99 {
		t.Errorf("PPN = %d bps / %d minor; want 1100/99", calculation.PpnBps, calculation.PpnMinor)
	}
	if calculation.GrandTotalMinor != 999 {
		t.Errorf("grand = %d; want 999 (900 + 99)", calculation.GrandTotalMinor)
	}
	if calculation.AfterDiscountMinor != 900 {
		t.Errorf("after discount = %d; want 900", calculation.AfterDiscountMinor)
	}

	fractional, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
		Lines:  []PurchaseOrderCalcLine{line(10000, 905)},
		PpnBps: 1100,
	})
	if err != nil {
		t.Fatalf("calculate fractional tax: %v", err)
	}
	if fractional.PpnMinor != 99 || fractional.GrandTotalMinor != 1004 {
		t.Errorf("fractional tax = %d / grand %d; want 99/1004",
			fractional.PpnMinor, fractional.GrandTotalMinor)
	}

	noPpn, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
		Lines: []PurchaseOrderCalcLine{line(10000, 1000)},
	})
	if err != nil {
		t.Fatalf("calculate with no PPN: %v", err)
	}
	if noPpn.PpnMinor != 0 || noPpn.GrandTotalMinor != 1000 {
		t.Errorf("no-PPN PPN = %d / grand %d; want 0/1000",
			noPpn.PpnMinor, noPpn.GrandTotalMinor)
	}
}

func TestPurchaseOrderAdjustmentIsRetired(t *testing.T) {
	base := PurchaseOrderCalcInput{
		Lines:  []PurchaseOrderCalcLine{line(10000, 1000)},
		PpnBps: 1100,
	}
	withAdjustment := base
	withAdjustment.AdjustmentMinor = -10
	withAdjustment.AdjustmentReason = "Round the printed total down"
	calculation, err := CalculatePurchaseOrder(withAdjustment)
	if err != nil {
		t.Fatalf("retired adjustment: %v", err)
	}
	if calculation.GrandTotalMinor != 1110 {
		t.Errorf("retired adjustment grand = %d; want 1110", calculation.GrandTotalMinor)
	}
	if calculation.AdjustmentMinor != 0 || calculation.AdjustmentReason != "" {
		t.Errorf("retired adjustment was stored: %d %q",
			calculation.AdjustmentMinor, calculation.AdjustmentReason)
	}
	if calculation.SubtotalMinor != 1000 || calculation.AfterDiscountMinor != 1000 ||
		calculation.PpnMinor != 110 {
		t.Errorf("retired adjustment moved the calculation: %+v", calculation)
	}

	for _, reason := range []string{"", "   ", "\t\n", strings.Repeat("界", 201)} {
		missing := base
		missing.AdjustmentMinor = -10
		missing.AdjustmentReason = reason
		if _, err := CalculatePurchaseOrder(missing); err != nil {
			t.Errorf("reason %q was refused after retirement: %v", reason, err)
		}
	}
}

func TestPurchaseOrderCalculationRejectsInvalidRowsAndPercents(t *testing.T) {
	cases := []struct {
		name  string
		input PurchaseOrderCalcInput
	}{
		{"zero quantity", PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{line(0, 10)}}},
		{"negative quantity", PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{line(-10000, 10)}}},
		{"negative unit price", PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{line(10000, -1)}}},
		{"row discount above 100", PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{
			discountedLine(10000, 100, 101),
		}}},
		{"row discount below 0", PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{
			discountedLine(10000, 100, -1),
		}}},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			if _, err := CalculatePurchaseOrder(testCase.input); !errors.Is(err, ErrPurchaseOrderInvalid) {
				t.Errorf("error = %v; want ErrPurchaseOrderInvalid", err)
			}
		})
	}
}

func TestPurchaseOrderCalculationRejectsOverflowInsteadOfWrapping(t *testing.T) {
	cases := []struct {
		name  string
		input PurchaseOrderCalcInput
		stage string
	}{
		{
			name:  "line gross",
			input: PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{line(MaxExactMinor, MaxExactMinor)}},
			stage: "line 1 gross",
		},
		{
			name: "subtotal",
			input: PurchaseOrderCalcInput{
				Lines: []PurchaseOrderCalcLine{
					line(10000, 5000000000000000), line(10000, 5000000000000000),
				},
			},
			stage: "subtotal",
		},
		{
			name: "grand total",
			input: PurchaseOrderCalcInput{
				Lines:  []PurchaseOrderCalcLine{line(10000, MaxExactMinor)},
				PpnBps: 1100,
			},
			stage: "grand total",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			_, err := CalculatePurchaseOrder(testCase.input)
			if !errors.Is(err, ErrPurchaseOrderInvalid) {
				t.Fatalf("error = %v; want ErrPurchaseOrderInvalid", err)
			}
			if !strings.Contains(err.Error(), testCase.stage) ||
				!strings.Contains(err.Error(), "exceeds the supported amount range") {
				t.Errorf("error = %v; want %q named as out of range", err, testCase.stage)
			}
		})
	}
}

func TestPurchaseOrderCalculationRefusesAmountsBeyondExactTransportRange(t *testing.T) {
	if MaxExactMinor != 9007199254740991 {
		t.Fatalf("MaxExactMinor = %d; want 2^53-1 (Number.MAX_SAFE_INTEGER)", MaxExactMinor)
	}
	cases := []struct {
		name  string
		input PurchaseOrderCalcInput
		stage string
	}{
		{
			name: "the judge's counterexample",
			input: PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{
				line(30000, 9007199254740991),
			}},
			stage: "line 1 gross",
		},
		{
			name: "unit price above the bound",
			input: PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{
				line(10000, MaxExactMinor+1),
			}},
			stage: "line 1 unit price",
		},
		{
			name: "scaled quantity above the bound",
			input: PurchaseOrderCalcInput{Lines: []PurchaseOrderCalcLine{
				line(MaxExactMinor+1, 1),
			}},
			stage: "line 1 quantity",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			_, err := CalculatePurchaseOrder(testCase.input)
			if !errors.Is(err, ErrPurchaseOrderInvalid) {
				t.Fatalf("error = %v; want ErrPurchaseOrderInvalid", err)
			}
			if !strings.Contains(err.Error(), testCase.stage) ||
				!strings.Contains(err.Error(), "exceeds the supported amount range") {
				t.Errorf("error = %v; want %q named as out of range", err, testCase.stage)
			}
		})
	}

	atBound, err := CalculatePurchaseOrder(PurchaseOrderCalcInput{
		Lines: []PurchaseOrderCalcLine{line(10000, MaxExactMinor)},
	})
	if err != nil {
		t.Fatalf("amount at the bound: %v", err)
	}
	if atBound.GrandTotalMinor != MaxExactMinor ||
		atBound.Lines[0].GrossMinor != MaxExactMinor {
		t.Errorf("at-bound calculation = %+v; want %d", atBound, MaxExactMinor)
	}
}

func TestPurchaseOrderPPNFollowsQuotationTaxSemantics(t *testing.T) {
	cases := []struct {
		name            string
		zone            string
		taxType         string
		serviceCategory string
		legacyCategory  string
		want            int16
	}{
		{"legacy FTZ", "FTZ", "", "", "", 0},
		{"legacy non-FTZ goods", "NonFTZ", "", "", "SupplyOnly", 1100},
		{"legacy service", "NonFTZ", "", "", "SupplyInstall", 0},
		{"legacy construction service", "NonFTZ", "", "", "SupplyInstallConstruction", 0},
		{"current non-FTZ goods", "NonFTZ", "Goods", "", "", 1100},
		{"current FTZ goods", "FTZ", "Goods", "", "", 0},
		{"current service", "NonFTZ", "Services", "NonConstruction", "", 0},
		{"current construction service", "NonFTZ", "Services", "Construction", "", 0},
		{"both models agree", "NonFTZ", "Goods", "", "SupplyOnly", 1100},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			got, err := PurchaseOrderPPNBps(
				testCase.zone, testCase.taxType, testCase.serviceCategory, testCase.legacyCategory)
			if err != nil {
				t.Fatalf("%s: %v", testCase.name, err)
			}
			if got != testCase.want {
				t.Errorf("%s = %d bps; want %d", testCase.name, got, testCase.want)
			}
		})
	}
	for _, bad := range []struct{ name, zone, taxType, serviceCategory, legacyCategory string }{
		{"non-FTZ without any basis", "NonFTZ", "", "", ""},
		{"unknown legacy category", "NonFTZ", "", "", "Unknown"},
		{"FTZ with a legacy category", "FTZ", "", "", "SupplyOnly"},
		{"unknown zone", "Nowhere", "", "", ""},
		{"goods with a service category", "NonFTZ", "Goods", "NonConstruction", ""},
		{"services without a category", "NonFTZ", "Services", "", ""},
		{"unknown tax type", "NonFTZ", "Beverages", "", ""},
	} {
		if _, err := PurchaseOrderPPNBps(
			bad.zone, bad.taxType, bad.serviceCategory, bad.legacyCategory,
		); !errors.Is(err, ErrPurchaseOrderInvalid) {
			t.Errorf("%s error = %v; want ErrPurchaseOrderInvalid", bad.name, err)
		}
	}
}

func TestPurchaseOrderCalculationCarriesNoInternalEconomics(t *testing.T) {
	forbidden := []string{"cost", "margin", "pph23", "profit", "nett"}
	var inspect func(reflect.Type)
	inspect = func(structType reflect.Type) {
		for index := 0; index < structType.NumField(); index++ {
			field := structType.Field(index)
			lower := strings.ToLower(field.Name)
			for _, word := range forbidden {
				if strings.Contains(lower, word) {
					t.Errorf("%s.%s carries internal economics (%q)",
						structType.Name(), field.Name, word)
				}
			}
			if field.Type.Kind() == reflect.Struct {
				inspect(field.Type)
			}
			if field.Type.Kind() == reflect.Slice &&
				field.Type.Elem().Kind() == reflect.Struct {
				inspect(field.Type.Elem())
			}
		}
	}
	inspect(reflect.TypeOf(PurchaseOrderCalcInput{}))
	inspect(reflect.TypeOf(PurchaseOrderCalc{}))
	inspect(reflect.TypeOf(PurchaseOrderCalcLine{}))
}
