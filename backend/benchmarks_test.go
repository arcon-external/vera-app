package backend

import (
	"fmt"
	"testing"
)

func realisticItems(n int) []QuotationItemInput {
	units := []string{"Lot", "PC", "EA", "Set", "Meter"}
	basePrices := []uint64{
		48_500_000, 1_250_000, 12_750_000, 7_200_000, 3_450_000,
		96_000_000, 875_000, 22_300_000, 5_600_000, 1_050_000,
	}
	quantities := []uint32{1, 120, 4, 1, 12, 2, 60, 8, 3, 250}
	margins := []uint16{20, 25, 18, 15, 22, 12, 30, 16, 24, 10}

	items := make([]QuotationItemInput, 0, n)
	for i := 0; i < n; i++ {
		items = append(items, QuotationItemInput{
			Description:   fmt.Sprintf("Line item %03d: supply and installation of plant", i+1),
			Qty:           quantities[i%len(quantities)],
			UoM:           units[i%len(units)],
			UnitPrice:     basePrices[i%len(basePrices)],
			MarginEnabled: i%7 != 0,
			MarginPercent: margins[i%len(margins)],
		})
	}
	return items
}

var benchmarkSizes = []int{4, 20, 100, 500}

func BenchmarkBuildPricing(b *testing.B) {
	for _, n := range benchmarkSizes {
		b.Run(fmt.Sprintf("lines=%d", n), func(b *testing.B) {
			items := mustBuildItems(b, realisticItems(n), "IDR")
			const ppnBps, servicesBps = 1100, 0

			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				summary := buildPricing(items, 5, ppnBps, servicesBps)
				if summary.CustomerGrandTotal == 0 {
					b.Fatal("unexpected zero grand total")
				}
			}
		})
	}
}

func BenchmarkBuildItemsAndPricing(b *testing.B) {
	for _, n := range benchmarkSizes {
		b.Run(fmt.Sprintf("lines=%d", n), func(b *testing.B) {
			input := realisticItems(n)
			const ppnBps, servicesBps = 1100, 0

			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				items := mustBuildItems(b, input, "IDR")
				summary := buildPricing(items, 5, ppnBps, servicesBps)
				if summary.CustomerGrandTotal == 0 {
					b.Fatal("unexpected zero grand total")
				}
			}
		})
	}
}

func BenchmarkApplyMarkup(b *testing.B) {
	costs := []uint64{1_250_000, 12_750_000, 48_500_000, 96_000_000}
	margins := []uint16{10, 15, 20, 25, 30}

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		got := applyMarkup(costs[i%len(costs)], margins[i%len(margins)])
		if got == 0 {
			b.Fatal("unexpected zero markup")
		}
	}
}
