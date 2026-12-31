package store

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
)

func minimalPDF(extraObjects []string, trailerExtra string) []byte {
	return classicPDF(
		append([]string{
			"<< /Type /Catalog /Pages 2 0 R >>",
			"<< /Type /Pages /Kids [] /Count 0 >>",
		}, extraObjects...),
		trailerExtra,
	)
}

func classicPDF(objects []string, trailerExtra string) []byte {
	var buffer bytes.Buffer
	buffer.WriteString("%PDF-1.7\n")
	offsets := make([]int, 0, len(objects))
	for index, object := range objects {
		offsets = append(offsets, buffer.Len())
		fmt.Fprintf(&buffer, "%d 0 obj\n%s\nendobj\n", index+1, object)
	}
	xrefOffset := buffer.Len()
	fmt.Fprintf(&buffer, "xref\n0 %d\n", len(objects)+1)
	buffer.WriteString("0000000000 65535 f \n")
	for _, offset := range offsets {
		fmt.Fprintf(&buffer, "%010d 00000 n \n", offset)
	}
	fmt.Fprintf(&buffer, "trailer\n<< /Size %d /Root 1 0 R", len(objects)+1)
	if trailerExtra != "" {
		buffer.WriteString(" ")
		buffer.WriteString(trailerExtra)
	}
	fmt.Fprintf(&buffer, " >>\nstartxref\n%d\n%%%%EOF\n", xrefOffset)
	return buffer.Bytes()
}

func TestValidatePurchaseOrderPDFAcceptsARealPDF(t *testing.T) {
	data := minimalPDF(nil, "")
	if err := ValidatePurchaseOrderPDF(data); err != nil {
		t.Fatalf("valid PDF refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFAcceptsBinaryContentAndTrailingWhitespace(t *testing.T) {
	stream := "<< /Length 8 >>\nstream\n\x00\xff%PDF-\\\nendstream"
	data := append(minimalPDF([]string{stream}, ""), '\n', '\r', '\n')
	if err := ValidatePurchaseOrderPDF(data); err != nil {
		t.Fatalf("binary PDF refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFRejectsGarbage(t *testing.T) {
	for name, data := range map[string][]byte{
		"empty":       {},
		"plain text":  []byte("this is not a PDF at all"),
		"header only": []byte("%PDF-1.7\n"),
		"no trailer":  []byte("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\nstartxref\n9\n%%EOF\n"),
		"no root":     []byte("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Size 2 >>\nstartxref\n9\n%%EOF\n"),
		"no eof":      []byte("%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Root 1 0 R >>\nendobj\ntrailer\n<< /Size 2 /Root 1 0 R >>\nstartxref\n9\n"),
	} {
		t.Run(name, func(t *testing.T) {
			err := ValidatePurchaseOrderPDF(data)
			if !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
				t.Fatalf("error = %v; want ErrPurchaseOrderDocumentInvalid", err)
			}
		})
	}
}

func TestValidatePurchaseOrderPDFRejectsEncryptedPDF(t *testing.T) {
	encrypted := minimalPDF(nil, "/Encrypt 9 0 R")
	err := ValidatePurchaseOrderPDF(encrypted)
	if !errors.Is(err, ErrPurchaseOrderDocumentEncrypted) {
		t.Fatalf("error = %v; want ErrPurchaseOrderDocumentEncrypted", err)
	}
	if !strings.Contains(err.Error(), "unlocked") {
		t.Errorf("message %q does not ask for an unlocked copy", err.Error())
	}
}

func xrefStreamPDF(root int, dictExtra string) []byte {
	var buffer bytes.Buffer
	buffer.WriteString("%PDF-1.7\n")
	buffer.WriteString("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
	buffer.WriteString("2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n")
	xrefOffset := buffer.Len()
	fmt.Fprintf(&buffer, "8 0 obj\n<< /Type/XRef /Size 9 /W [1 2 1] /Root %d 0 R %s/Length 0 >>\nstream\n\nendstream\nendobj\n", root, dictExtra)
	fmt.Fprintf(&buffer, "startxref\n%d\n%%%%EOF\n", xrefOffset)
	return buffer.Bytes()
}

func TestValidatePurchaseOrderPDFRejectsEncryptedXrefStreamPDF(t *testing.T) {
	if err := ValidatePurchaseOrderPDF(xrefStreamPDF(1, "/Encrypt 8 0 R ")); !errors.Is(err, ErrPurchaseOrderDocumentEncrypted) {
		t.Fatalf("error = %v; want ErrPurchaseOrderDocumentEncrypted", err)
	}
}

func TestValidatePurchaseOrderPDFAcceptsCompactXrefStream(t *testing.T) {
	if err := ValidatePurchaseOrderPDF(xrefStreamPDF(1, "")); err != nil {
		t.Fatalf("valid xref-stream PDF refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFIgnoresEncryptInsideContent(t *testing.T) {
	literal := "trailer << /Root 999 0 R /Encrypt 9 0 R >>"
	content := fmt.Sprintf("<< /Length %d >>\nstream\nBT (%s) Tj ET\nendstream", len(literal), literal)
	if err := ValidatePurchaseOrderPDF(minimalPDF([]string{content}, "")); err != nil {
		t.Fatalf("valid PDF with trailer text in its content refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFIgnoresStructureTokensInsideContent(t *testing.T) {
	content := "1 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n" +
		"trailer\n<< /Root 999 0 R /Encrypt 9 0 R >>"
	stream := fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(content), content)
	if err := ValidatePurchaseOrderPDF(minimalPDF([]string{stream}, "")); err != nil {
		t.Fatalf("valid PDF with structure tokens inside a stream refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFIgnoresEncryptTextInContent(t *testing.T) {
	content := "<< /Length 18 >>\nstream\nBT (/Encrypt) Tj ET\nendstream"
	if err := ValidatePurchaseOrderPDF(minimalPDF([]string{content}, "")); err != nil {
		t.Fatalf("valid PDF with /Encrypt text refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFRejectsForgedStructure(t *testing.T) {
	forged := []byte("%PDF-1.7\n1 0 obj\nnot-an-object endobj\ntrailer << /Root 999 0 R >>\nstartxref\nbanana\n%%EOF\n")
	if err := ValidatePurchaseOrderPDF(forged); !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
		t.Fatalf("forged file error = %v; want ErrPurchaseOrderDocumentInvalid", err)
	}
}

func TestValidatePurchaseOrderPDFRejectsAFakeRoot(t *testing.T) {
	for name, testCase := range map[string]struct {
		objects []string
		root    string
	}{
		"missing object": {
			objects: []string{"<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [] /Count 0 >>"},
			root:    "3 0 R",
		},
		"not a catalog": {
			objects: []string{"<< /Type /Pages /Kids [] /Count 0 >>", "<< /Type /Pages /Kids [] /Count 0 >>"},
			root:    "1 0 R",
		},
		"not a dict": {
			objects: []string{"42", "<< /Type /Pages /Kids [] /Count 0 >>"},
			root:    "1 0 R",
		},
	} {
		t.Run(name, func(t *testing.T) {
			var buffer bytes.Buffer
			buffer.WriteString("%PDF-1.7\n")
			offsets := make([]int, 0, len(testCase.objects))
			for index, object := range testCase.objects {
				offsets = append(offsets, buffer.Len())
				fmt.Fprintf(&buffer, "%d 0 obj\n%s\nendobj\n", index+1, object)
			}
			xrefOffset := buffer.Len()
			fmt.Fprintf(&buffer, "xref\n0 %d\n", len(testCase.objects)+1)
			buffer.WriteString("0000000000 65535 f \n")
			for _, offset := range offsets {
				fmt.Fprintf(&buffer, "%010d 00000 n \n", offset)
			}
			fmt.Fprintf(&buffer, "trailer\n<< /Size %d /Root %s >>\nstartxref\n%d\n%%%%EOF\n",
				len(testCase.objects)+1, testCase.root, xrefOffset)
			if err := ValidatePurchaseOrderPDF(buffer.Bytes()); !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
				t.Fatalf("error = %v; want ErrPurchaseOrderDocumentInvalid", err)
			}
		})
	}
}

func TestValidatePurchaseOrderPDFAcceptsACatalogInsideAnObjectStream(t *testing.T) {
	data := compressedCatalogPDF(false)
	if err := ValidatePurchaseOrderPDF(data); err != nil {
		t.Fatalf("catalog inside an object stream refused: %v", err)
	}
	missing := compressedCatalogPDF(true)
	if err := ValidatePurchaseOrderPDF(missing); !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
		t.Fatalf("missing catalog error = %v; want ErrPurchaseOrderDocumentInvalid", err)
	}
}

func compressedCatalogPDF(omitHeader bool) []byte {
	body := "6 0\n<</Type /Catalog>>"
	if omitHeader {
		body = "<</Type /Catalog>>"
	}
	var buffer bytes.Buffer
	buffer.WriteString("%PDF-1.7\n")
	fmt.Fprintf(&buffer, "1 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Length %d >>\nstream\n%s\nendstream\nendobj\n",
		len(body), body)
	xrefOffset := buffer.Len()
	fmt.Fprintf(&buffer, "8 0 obj\n<< /Type/XRef /Size 9 /W [1 2 1] /Root 6 0 R /Length 0 >>\nstream\n\nendstream\nendobj\n")
	fmt.Fprintf(&buffer, "startxref\n%d\n%%%%EOF\n", xrefOffset)
	return buffer.Bytes()
}

func TestValidatePurchaseOrderPDFRejectsATruncatedXrefStream(t *testing.T) {
	data := xrefStreamPDF(1, "")
	index := bytes.LastIndex(data, []byte("startxref"))
	truncated := append([]byte{}, data[:index]...)
	truncated = append(truncated, []byte("startxref\n999999\n%%EOF\n")...)
	if err := ValidatePurchaseOrderPDF(truncated); !errors.Is(err, ErrPurchaseOrderDocumentInvalid) {
		t.Fatalf("error = %v; want ErrPurchaseOrderDocumentInvalid", err)
	}
}

func TestValidatePurchaseOrderPDFRejectsEncryptedFixturesFromTheJudge(t *testing.T) {
	for _, name := range []string{"real-encrypted.pdf", "real-escaped-encrypted.pdf"} {
		t.Run(name, func(t *testing.T) {
			data, err := os.ReadFile("../testdata/pdf/" + name)
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}
			if err := ValidatePurchaseOrderPDF(data); !errors.Is(err, ErrPurchaseOrderDocumentEncrypted) {
				t.Fatalf("error = %v; want ErrPurchaseOrderDocumentEncrypted", err)
			}
		})
	}
}

func TestValidatePurchaseOrderPDFAcceptsTheJudgeValidLiteralFixture(t *testing.T) {
	data, err := os.ReadFile("../testdata/pdf/real-valid-literal.pdf")
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	if err := ValidatePurchaseOrderPDF(data); err != nil {
		t.Fatalf("real MuPDF PDF refused: %v", err)
	}
}

func TestValidatePurchaseOrderPDFEnforcesTheByteBound(t *testing.T) {
	oversized := make([]byte, MaxPurchaseOrderDocumentBytes+1)
	copy(oversized, "%PDF-1.7\n")
	copy(oversized[len(oversized)-16:], "\nstartxref\n9\n%%EOF\n")
	err := ValidatePurchaseOrderPDF(oversized)
	if !errors.Is(err, ErrPurchaseOrderDocumentTooLarge) {
		t.Fatalf("error = %v; want ErrPurchaseOrderDocumentTooLarge", err)
	}
	if !strings.Contains(err.Error(), "20 MB") {
		t.Errorf("message %q does not name the bound", err.Error())
	}
}

func TestValidatePurchaseOrderPDFAcceptsExactlyTheByteBound(t *testing.T) {
	base := minimalPDF(nil, "")
	trailerStart := bytes.Index(base, []byte("trailer"))
	exact := make([]byte, 0, int(MaxPurchaseOrderDocumentBytes))
	exact = append(exact, base[:trailerStart]...)
	exact = append(exact, bytes.Repeat([]byte(" "), int(MaxPurchaseOrderDocumentBytes)-len(base))...)
	exact = append(exact, base[trailerStart:]...)
	if len(exact) != int(MaxPurchaseOrderDocumentBytes) {
		t.Fatalf("exact fixture is %d bytes; want %d", len(exact), MaxPurchaseOrderDocumentBytes)
	}
	if err := ValidatePurchaseOrderPDF(exact); err != nil {
		t.Fatalf("PDF at exactly the bound refused: %v", err)
	}
}
