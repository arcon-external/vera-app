package backend

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"vera-app/backend/poreport"
	"vera-app/backend/render/report"
)

func (q *Quotation) ExportPurchaseOrderReport(reportJSON string) (string, error) {
	if err := q.requireAdmin(q.ctx); err != nil {
		return "", err
	}
	document, err := report.DecodeExport([]byte(reportJSON))
	if err != nil {
		return "", err
	}

	fonts, err := fs.Sub(backAssets, "assets")
	if err != nil {
		return "", fmt.Errorf("load report fonts: %w", err)
	}
	pdf, err := report.RenderExport(document, fonts)
	if err != nil {
		return "", fmt.Errorf("render purchase order report: %w", err)
	}
	overview := document.Overview()

	filePath, err := saveFileDialog(q.ctx, runtime.SaveDialogOptions{
		Title:           "Save Purchase Order Report",
		DefaultFilename: reportFilename(overview),
		Filters:         []runtime.FileFilter{{DisplayName: "PDF Files (*.pdf)", Pattern: "*.pdf"}},
	})
	if err != nil {
		return "", fmt.Errorf("open save dialog: %w", err)
	}
	if filePath == "" {
		return "", nil
	}
	validatedPath, err := validateSavePath(filePath)
	if err != nil {
		return "", fmt.Errorf("validate purchase order report path: %w", err)
	}
	if err := writeReportFile(validatedPath, pdf); err != nil {
		return "", err
	}
	return validatedPath, nil
}

func (q *Quotation) ExportPurchaseOrderReportXLSX(reportJSON string) (string, error) {
	if err := q.requireAdmin(q.ctx); err != nil {
		return "", err
	}
	document, err := report.DecodeExport([]byte(reportJSON))
	if err != nil {
		return "", err
	}
	workbook, err := report.RenderXLSX(document)
	if err != nil {
		return "", fmt.Errorf("render purchase order report workbook: %w", err)
	}
	overview := document.Overview()

	filePath, err := saveFileDialog(q.ctx, runtime.SaveDialogOptions{
		Title:           "Save Purchase Order Report",
		DefaultFilename: reportFilenameWithExtension(overview, ".xlsx"),
		Filters:         []runtime.FileFilter{{DisplayName: "Excel Files (*.xlsx)", Pattern: "*.xlsx"}},
	})
	if err != nil {
		return "", fmt.Errorf("open save dialog: %w", err)
	}
	if filePath == "" {
		return "", nil
	}
	validatedPath, err := validateSavePathForExtension(filePath, ".xlsx")
	if err != nil {
		return "", fmt.Errorf("validate purchase order report workbook path: %w", err)
	}
	if err := writeReportFile(validatedPath, workbook); err != nil {
		return "", err
	}
	return validatedPath, nil
}

func reportFilename(snapshot poreport.Report) string {
	return reportFilenameWithExtension(snapshot, ".pdf")
}

func reportFilenameWithExtension(snapshot poreport.Report, extension string) string {
	from := strings.TrimSpace(snapshot.Filter.From)
	to := strings.TrimSpace(snapshot.Filter.To)
	if from == "" || to == "" {
		return "purchase-order-report" + extension
	}
	return fmt.Sprintf("Purchase_Order_Report_%s_to_%s%s", from, to, extension)
}

func writeReportFile(path string, data []byte) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".report-*.tmp")
	if err != nil {
		return fmt.Errorf("create purchase order report: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }
	if err := tmp.Chmod(0o644); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("set purchase order report permissions: %w", err)
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("write purchase order report: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("sync purchase order report: %w", err)
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return fmt.Errorf("close purchase order report: %w", err)
	}
	if err := os.Rename(tmpPath, path); err != nil {
		cleanup()
		return fmt.Errorf("replace purchase order report: %w", err)
	}
	return nil
}
