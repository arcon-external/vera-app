package store

import (
	"bytes"
	"compress/zlib"
	"errors"
	"fmt"
	"strings"
	"testing"
)

const forwardLengthContent = "BT /F1 12 Tf 10 50 Td (endstream\n1 0 obj\n<< /Type /Pages >>\nendobj\n) Tj ET"

func forwardLengthPDF(indirect bool) []byte {
	contentLength := fmt.Sprintf("%d", len(forwardLengthContent))
	lengthEntry := contentLength
	if indirect {
		lengthEntry = "5 0 R"
	}
	return classicPDF([]string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 6 0 R >> >> >>",
		fmt.Sprintf("<< /Length %s >>\nstream\n%s\nendstream", lengthEntry, forwardLengthContent),
		contentLength,
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	}, "")
}

func forwardLengthPageText(data []byte) []byte {
	marker := []byte("stream\n")
	start := bytes.Index(data, marker)
	if start < 0 {
		return nil
	}
	start += len(marker)
	end := start + len(forwardLengthContent)
	if end > len(data) {
		return nil
	}
	return data[start:end]
}

func TestValidatePurchaseOrderPDFAcceptsPairedDirectAndForwardLength(t *testing.T) {
	direct := forwardLengthPDF(false)
	forward := forwardLengthPDF(true)

	if got := forwardLengthPageText(direct); !bytes.Equal(got, []byte(forwardLengthContent)) {
		t.Fatalf("direct fixture page text = %q; want %q", got, forwardLengthContent)
	}
	if got := forwardLengthPageText(forward); !bytes.Equal(got, []byte(forwardLengthContent)) {
		t.Fatalf("forward fixture page text = %q; want %q", got, forwardLengthContent)
	}

	for name, data := range map[string][]byte{"direct": direct, "forward": forward} {
		t.Run(name, func(t *testing.T) {
			if err := ValidatePurchaseOrderPDF(data); err != nil {
				t.Fatalf("valid PDF with a %s /Length refused: %v", name, err)
			}
		})
	}
}

const flateCatalogObject = "6 0\n<</Type /Catalog /Pages 2 0 R>>"

func flateCompressedCatalogPDF(filterEntry string) []byte {
	var compressed bytes.Buffer
	writer := zlib.NewWriter(&compressed)
	if _, err := writer.Write([]byte(flateCatalogObject)); err != nil {
		panic(err)
	}
	if err := writer.Close(); err != nil {
		panic(err)
	}
	body := compressed.Bytes()

	var buffer bytes.Buffer
	buffer.WriteString("%PDF-1.7\n")
	filter := ""
	if filterEntry != "" {
		filter = " /Filter " + filterEntry
	}
	fmt.Fprintf(&buffer, "1 0 obj\n<< /Type /ObjStm /N 1 /First 4%s /Length %d >>\nstream\n", filter, len(body))
	buffer.Write(body)
	buffer.WriteString("\nendstream\nendobj\n")
	buffer.WriteString("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n")
	buffer.WriteString("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\n")
	xrefOffset := buffer.Len()
	buffer.WriteString("8 0 obj\n<< /Type /XRef /Size 9 /W [1 4 2] /Root 6 0 R /Length 0 >>\nstream\n\nendstream\nendobj\n")
	fmt.Fprintf(&buffer, "startxref\n%d\n%%%%EOF\n", xrefOffset)
	return buffer.Bytes()
}

func TestValidatePurchaseOrderPDFAcceptsAFlateCompressedCatalog(t *testing.T) {
	for name, filter := range map[string]string{
		"name":                 "/FlateDecode",
		"abbreviation":         "/Fl",
		"single-element array": "[/FlateDecode]",
	} {
		t.Run(name, func(t *testing.T) {
			if err := ValidatePurchaseOrderPDF(flateCompressedCatalogPDF(filter)); err != nil {
				t.Fatalf("valid Flate-compressed catalog refused: %v", err)
			}
		})
	}
}

func TestValidatePurchaseOrderPDFRejectsAnUnsupportedObjectStreamFilter(t *testing.T) {
	err := ValidatePurchaseOrderPDF(flateCompressedCatalogPDF("/LZWDecode"))
	if !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
		t.Fatalf("error = %v; want ErrPurchaseOrderDocumentInvalid", err)
	}
	if !strings.Contains(err.Error(), "LZWDecode") {
		t.Errorf("message %q does not name the unsupported filter", err.Error())
	}
	if !strings.Contains(err.Error(), "FlateDecode") {
		t.Errorf("message %q does not name the supported filter", err.Error())
	}
}

func TestValidatePurchaseOrderPDFRejectsACorruptFlateObjectStream(t *testing.T) {
	data := flateCompressedCatalogPDF("/FlateDecode")
	start := bytes.Index(data, []byte("stream\n")) + len("stream\n")
	if start < len("stream\n") || start >= len(data) {
		t.Fatalf("fixture has no stream body")
	}
	data[start] = 0x00
	err := ValidatePurchaseOrderPDF(data)
	if !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
		t.Fatalf("error = %v; want ErrPurchaseOrderDocumentInvalid", err)
	}
	if !strings.Contains(err.Error(), "FlateDecode") {
		t.Errorf("message %q does not name the filter it could not read", err.Error())
	}
}

func TestValidatePurchaseOrderPDFRejectsAForwardLengthStillNeedingAFallback(t *testing.T) {
	data := forwardLengthPDF(true)
	missing := bytes.Replace(data, []byte("5 0 obj\n"+fmt.Sprintf("%d", len(forwardLengthContent))+"\nendobj\n"), nil, 1)
	if bytes.Equal(missing, data) {
		t.Fatalf("fixture did not contain object 5")
	}
	if err := ValidatePurchaseOrderPDF(missing); err != nil {
		if !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
			t.Fatalf("error = %v; want ErrPurchaseOrderDocumentInvalid", err)
		}
		return
	}
	t.Fatalf("a forward /Length naming a missing object was silently accepted")
}
