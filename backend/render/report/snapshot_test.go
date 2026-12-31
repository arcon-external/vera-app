package report

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

type sharedSnapshotFixture struct {
	Description string `json:"description"`
	Expected    struct {
		Metrics []string `json:"metrics"`
		PDF     struct {
			FilterRange string `json:"filterRange"`
			GeneratedAt string `json:"generatedAt"`
			AsOf        string `json:"asOf"`
		} `json:"pdf"`
		Screen struct {
			AsOfDate    string `json:"asOfDate"`
			FilterRange string `json:"filterRange"`
		} `json:"screen"`
	} `json:"expected"`
	Report json.RawMessage `json:"report"`
}

func loadSharedSnapshotFixture(t *testing.T) sharedSnapshotFixture {
	t.Helper()
	path := filepath.Join("testdata", "report_snapshot.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	var fixture sharedSnapshotFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("parse %s: %v", path, err)
	}
	if fixture.Description == "" || len(fixture.Expected.Metrics) == 0 || len(fixture.Report) == 0 {
		t.Fatalf("%s is missing its description, expected metrics or report", path)
	}
	return fixture
}

func TestSharedSnapshotIsTheSampleFixture(t *testing.T) {
	fixture := loadSharedSnapshotFixture(t)
	snapshot, err := DecodeSnapshot(fixture.Report)
	if err != nil {
		t.Fatalf("decode shared snapshot: %v", err)
	}
	if os.Getenv("UPDATE_REPORT_SNAPSHOT") != "" {
		raw, err := json.MarshalIndent(sampleReport(), "", "  ")
		if err != nil {
			t.Fatalf("marshal shared snapshot: %v", err)
		}
		updated := sharedSnapshotFixture{
			Description: fixture.Description,
			Expected:    fixture.Expected,
			Report:      raw,
		}
		encoded, err := json.MarshalIndent(updated, "", "  ")
		if err != nil {
			t.Fatalf("encode shared snapshot: %v", err)
		}
		path := filepath.Join("testdata", "report_snapshot.json")
		if err := os.WriteFile(path, append(encoded, '\n'), 0o644); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		fixture = loadSharedSnapshotFixture(t)
		snapshot, err = DecodeSnapshot(fixture.Report)
		if err != nil {
			t.Fatalf("decode regenerated shared snapshot: %v", err)
		}
	}
	if want := sampleReport(); !reflect.DeepEqual(snapshot, want) {
		t.Fatalf("shared snapshot differs from sampleReport(); regenerate it with UPDATE_REPORT_SNAPSHOT=1")
	}
}

func TestSharedSnapshotPDFPrintsTheSameMetricsAsTheScreen(t *testing.T) {
	fixture := loadSharedSnapshotFixture(t)
	snapshot, err := DecodeSnapshot(fixture.Report)
	if err != nil {
		t.Fatalf("decode shared snapshot: %v", err)
	}

	pdf, err := Render(snapshot, os.DirFS("../../assets"))
	if err != nil {
		t.Fatalf("Render: %v", err)
	}
	pages := binaryPDFText(t, pdf)
	text := strings.Join(pages, "\n")
	requireText(t, text,
		fixture.Expected.PDF.FilterRange,
		fixture.Expected.PDF.GeneratedAt,
		fixture.Expected.PDF.AsOf,
	)
	requireText(t, text, fixture.Expected.Metrics...)
	if strings.Contains(text, "11.11%") {
		t.Errorf("the shared PDF printed the costed-denominator percentage 11.11%%")
	}

	renderer, err := testReportRenderer(snapshot)
	if err != nil {
		t.Fatalf("layout shared snapshot: %v", err)
	}
	requireText(t, pageText(renderer.canvas.pages), fixture.Expected.Metrics...)
}
