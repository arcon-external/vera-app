package store

import (
	"bytes"
	"errors"
	"fmt"
	"strconv"
)

const MaxPurchaseOrderDocumentBytes int64 = 20 << 20

var (
	ErrPurchaseOrderDocumentInvalid             = errors.New("the customer PO document is not a valid PDF")
	ErrPurchaseOrderDocumentEncrypted           = errors.New("the customer PO PDF is password-protected; an unlocked copy is required")
	ErrPurchaseOrderDocumentTooLarge            = fmt.Errorf("the customer PO PDF is larger than 20 MB")
	ErrPurchaseOrderDocumentNotFound            = errors.New("customer PO document not found")
	ErrPurchaseOrderDocumentRemovalNotConfirmed = errors.New("confirm removing the customer PO PDF")
)

func ValidatePurchaseOrderPDF(data []byte) error {
	if int64(len(data)) > MaxPurchaseOrderDocumentBytes {
		return ErrPurchaseOrderDocumentTooLarge
	}
	if len(data) == 0 {
		return fmt.Errorf("%w: the file is empty", ErrPurchaseOrderDocumentInvalid)
	}
	if !bytes.HasPrefix(data, []byte("%PDF-")) || len(data) < 8 ||
		data[5] < '0' || data[5] > '9' || data[6] != '.' ||
		data[7] < '0' || data[7] > '9' {
		return fmt.Errorf("%w: it does not start with a PDF header", ErrPurchaseOrderDocumentInvalid)
	}
	if !pdfEndsWithEOF(data) {
		return fmt.Errorf("%w: it has no end-of-file marker", ErrPurchaseOrderDocumentInvalid)
	}
	encrypted, err := inspectPDFStructure(data)
	if err != nil {
		return err
	}
	if encrypted {
		return ErrPurchaseOrderDocumentEncrypted
	}
	return nil
}

func pdfEndsWithEOF(data []byte) bool {
	trimmed := bytes.TrimRight(data, " \t\r\n\f\v\x00")
	return bytes.HasSuffix(trimmed, []byte("%%EOF"))
}

func ParsePurchaseOrderDocumentVersion(raw string) (int32, error) {
	value, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || value < 1 {
		return 0, fmt.Errorf("%w: document version must be a positive number", ErrPurchaseOrderDocumentInvalid)
	}
	return int32(value), nil
}
