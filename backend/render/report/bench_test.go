package report

import (
	"os"
	"testing"
)

func BenchmarkRenderTypicalReport(b *testing.B) {
	snapshot := sampleReport()
	fonts := os.DirFS("../../assets")
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := Render(snapshot, fonts); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkRender120PeriodReport(b *testing.B) {
	snapshot := longReport(120)
	fonts := os.DirFS("../../assets")
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := Render(snapshot, fonts); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkRenderDayReport(b *testing.B) {
	snapshot := dayReport()
	fonts := os.DirFS("../../assets")
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := Render(snapshot, fonts); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkRenderCurrentYearReport(b *testing.B) {
	snapshot := currentYearReport()
	fonts := os.DirFS("../../assets")
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := Render(snapshot, fonts); err != nil {
			b.Fatal(err)
		}
	}
}
