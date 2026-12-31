package backend

import (
	"testing"
	"unsafe"
)

func classOf(n uintptr) uintptr {
	for _, c := range []uintptr{8, 16, 24, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 256, 288, 320, 352, 384, 416, 448, 480, 512, 576, 640, 704, 768, 896, 1024} {
		if n <= c {
			return c
		}
	}
	return n
}

func TestQuotationInputStaysInTheSmallerSizeClass(t *testing.T) {
	got := unsafe.Sizeof(QuotationInput{})
	if class := classOf(got); class != 160 {
		t.Errorf("QuotationInput is %d bytes, landing in size class %d; the field order puts it in class 160. "+
			"A field was added in a position that costs another 8 or 16 bytes per quotation.", got, class)
	}
}

func TestQuotationItemInputStaysInTheSmallerSizeClass(t *testing.T) {
	got := unsafe.Sizeof(QuotationItemInput{})
	if got != 80 {
		t.Errorf("QuotationItemInput is %d bytes, want 80; the field order is no longer at its size floor "+
			"(pointer-bearing fields must lead; a field added in a padding position costs every line item).", got)
	}
	if class := classOf(got); class != 80 {
		t.Errorf("QuotationItemInput lands in size class %d, want 80.", class)
	}
}
