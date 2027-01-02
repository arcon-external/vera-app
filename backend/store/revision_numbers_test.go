package store

import (
	"context"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
)

type recordingTracer struct {
	mu      sync.Mutex
	queries []string
}

func (t *recordingTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.queries = append(t.queries, data.SQL)
	return ctx
}

func (t *recordingTracer) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func (t *recordingTracer) recorded() []string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return append([]string(nil), t.queries...)
}

func (t *recordingTracer) reset() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.queries = nil
}

func (t *recordingTracer) mentions(fragment string) bool {
	for _, query := range t.recorded() {
		if strings.Contains(query, fragment) {
			return true
		}
	}
	return false
}

var documentColumns = []string{"pdf_data", "html_snapshot", "quotation_documents", "pdf_path"}

func TestListRevisionNumbersDoesNotFetchTheDocument(t *testing.T) {
	database, tracer := openTracedSchema(t, "vera_test_revision_numbers")

	tracer.reset()
	if _, err := database.ListRevisionNumbers(testOrgCtx(t, database), 1); err != nil {
		t.Fatalf("ListRevisionNumbers: %v", err)
	}

	if len(tracer.recorded()) == 0 {
		t.Fatal("the tracer recorded no statements, so this test proves nothing")
	}
	for _, column := range documentColumns {
		if tracer.mentions(column) {
			t.Errorf("listing revision numbers reached for %q:\n%s",
				column, strings.Join(tracer.recorded(), "\n"))
		}
	}
}

func TestTheTracerSeesDocumentReads(t *testing.T) {
	database, tracer := openTracedSchema(t, "vera_test_tracer_probe")

	tracer.reset()
	_, _ = database.GetQuotation(testOrgCtx(t, database), 1, nil)

	for _, column := range []string{"pdf_data", "html_snapshot"} {
		if !tracer.mentions(column) {
			t.Errorf("the tracer did not see %q in GetQuotation, so it cannot be "+
				"trusted to see it in ListRevisionNumbers either", column)
		}
	}
}

func TestListRevisionNumbersIsNeverNil(t *testing.T) {
	database, _ := openTracedSchema(t, "vera_test_revision_numbers_nil")

	revisions, err := database.ListRevisionNumbers(testOrgCtx(t, database), 424242)
	if err != nil {
		t.Fatalf("ListRevisionNumbers: %v", err)
	}
	if revisions == nil {
		t.Fatal("returned nil; it would serialise as JSON null on the wire")
	}
	if len(revisions) != 0 {
		t.Fatalf("revisions = %v; want empty for an unknown quotation", revisions)
	}
}
