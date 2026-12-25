package backend

import (
	"bytes"
	"strings"
	"testing"
)

func TestNormalizePDFTimestampsIgnoresChromeDates(t *testing.T) {
	first := []byte("%PDF-1.4\n/Producer (Skia/PDF m155)\n/CreationDate (D:20261225085131+00'00')\n/ModDate (D:20261225085131+00'00')>>\nendobj\ntrailer\n")
	second := []byte("%PDF-1.4\n/Producer (Skia/PDF m155)\n/CreationDate (D:20261225085132+00'00')\n/ModDate (D:20261225085132+00'00')>>\nendobj\ntrailer\n")
	if bytes.Equal(first, second) {
		t.Fatal("test setup: raw renders must differ in their timestamps")
	}
	zeros := strings.Repeat("0", len("20261225085131+00'00'"))
	want := []byte("%PDF-1.4\n/Producer (Skia/PDF m155)\n/CreationDate (D:" + zeros + ")\n/ModDate (D:" + zeros + ")>>\nendobj\ntrailer\n")

	gotFirst := normalizePDFTimestamps(first)
	gotSecond := normalizePDFTimestamps(second)
	if !bytes.Equal(gotFirst, gotSecond) {
		t.Errorf("normalised renders still differ:\nfirst:  %q\nsecond: %q", gotFirst, gotSecond)
	}
	if !bytes.Equal(gotFirst, want) {
		t.Errorf("normalised render = %q, want %q", gotFirst, want)
	}
	if len(gotFirst) != len(first) {
		t.Errorf("normalised length = %d, want %d", len(gotFirst), len(first))
	}
	if !bytes.Equal(first, []byte("%PDF-1.4\n/Producer (Skia/PDF m155)\n/CreationDate (D:20261225085131+00'00')\n/ModDate (D:20261225085131+00'00')>>\nendobj\ntrailer\n")) {
		t.Error("normalizePDFTimestamps mutated its input")
	}
}

func TestNormalizePDFTimestampsIgnoresXMPDates(t *testing.T) {
	first := []byte(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><xmp:CreateDate>2026-12-25T08:51:31+00:00</xmp:CreateDate><xmp:ModifyDate>2026-12-25T08:51:31+00:00</xmp:ModifyDate><xmp:MetadataDate>2026-12-25T08:51:31+00:00</xmp:MetadataDate><xmp:Title>Quotation</xmp:Title></x:xmpmeta>`)
	second := []byte(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><xmp:CreateDate>2026-12-25T08:51:32+00:00</xmp:CreateDate><xmp:ModifyDate>2026-12-25T08:51:32+00:00</xmp:ModifyDate><xmp:MetadataDate>2026-12-25T08:51:32+00:00</xmp:MetadataDate><xmp:Title>Quotation</xmp:Title></x:xmpmeta>`)
	if bytes.Equal(first, second) {
		t.Fatal("test setup: raw XMP packets must differ in their timestamps")
	}

	gotFirst := normalizePDFTimestamps(first)
	gotSecond := normalizePDFTimestamps(second)
	if !bytes.Equal(gotFirst, gotSecond) {
		t.Errorf("normalised XMP packets still differ:\nfirst:  %q\nsecond: %q", gotFirst, gotSecond)
	}
	if len(gotFirst) != len(first) {
		t.Errorf("normalised length = %d, want %d", len(gotFirst), len(first))
	}
	for _, tag := range []string{"<xmp:CreateDate>", "</xmp:CreateDate>", "<xmp:ModifyDate>", "</xmp:ModifyDate>", "<xmp:MetadataDate>", "</xmp:MetadataDate>"} {
		if !bytes.Contains(gotFirst, []byte(tag)) {
			t.Errorf("normalisation lost a timestamp tag: %s missing", tag)
		}
	}
	if !bytes.Contains(gotFirst, []byte("<xmp:Title>Quotation</xmp:Title>")) {
		t.Error("normalisation touched non-timestamp XMP content")
	}
}

func TestNormalizePDFTimestampsLeavesUntimestampedBytesAlone(t *testing.T) {
	in := []byte("%PDF-1.4\n/Producer (gpdf)\ntrailer\n%%EOF\n")
	got := normalizePDFTimestamps(in)
	if !bytes.Equal(got, in) {
		t.Errorf("normalised a document with no timestamps: got %q, want %q", got, in)
	}
}

func TestNormalizePDFTimestampsKeepsNonTimestampDifferences(t *testing.T) {
	base := []byte("/CreationDate (D:20261225085131+00'00')\n<</Title (Quotation A)>>")
	changed := []byte("/CreationDate (D:20261225085132+00'00')\n<</Title (Quotation B)>>")
	if bytes.Equal(normalizePDFTimestamps(base), normalizePDFTimestamps(changed)) {
		t.Error("normalisation hid a non-timestamp difference: the guard would pass a changed export")
	}
}

// normalizePDFTimestamps blanks the volatile creation/modification timestamps
// Chrome's PrintToPDF embeds in two otherwise identical renders: the PDF info
// dictionary values in /CreationDate (D:...) and /ModDate (D:...), and any XMP
// metadata text in CreateDate, ModifyDate or MetadataDate elements. The filler
// is same-length ASCII zeros so offsets stay intact, and documents without
// timestamps (the native gpdf renderer) come back unchanged.
func normalizePDFTimestamps(b []byte) []byte {
	out := append([]byte(nil), b...)

	for _, key := range [][]byte{[]byte("/CreationDate"), []byte("/ModDate")} {
		for search := 0; ; {
			rel := bytes.Index(out[search:], key)
			if rel < 0 {
				break
			}
			i := search + rel
			j := i + len(key)
			for j < len(out) && isPDFSpace(out[j]) {
				j++
			}
			if j+2 < len(out) && out[j] == '(' && out[j+1] == 'D' && out[j+2] == ':' {
				k := j + 3
				depth := 1
				for k < len(out) {
					if out[k] == '\\' {
						k += 2
						continue
					}
					if out[k] == '(' {
						depth++
					} else if out[k] == ')' {
						depth--
						if depth == 0 {
							break
						}
					}
					k++
				}
				if k < len(out) && out[k] == ')' {
					for p := j + 3; p < k; p++ {
						out[p] = '0'
					}
				}
			}
			search = i + len(key)
		}
	}

	for _, name := range [][]byte{[]byte("CreateDate"), []byte("ModifyDate"), []byte("MetadataDate")} {
		out = normalizeXMPElement(out, name)
	}
	return out
}

func isPDFSpace(c byte) bool {
	switch c {
	case 0, '\t', '\n', '\f', '\r', ' ':
		return true
	}
	return false
}

func normalizeXMPElement(out []byte, localName []byte) []byte {
	for pos := 0; pos < len(out); {
		rel := bytes.IndexByte(out[pos:], '<')
		if rel < 0 {
			break
		}
		start := pos + rel
		if start+1 >= len(out) || out[start+1] == '/' || out[start+1] == '?' || out[start+1] == '!' {
			pos = start + 1
			continue
		}
		gtRel := bytes.IndexByte(out[start:], '>')
		if gtRel < 0 {
			break
		}
		gt := start + gtRel
		tag := out[start+1 : gt]
		selfClosing := len(tag) > 0 && tag[len(tag)-1] == '/'
		if selfClosing {
			tag = tag[:len(tag)-1]
		}
		name := tag
		if sp := bytes.IndexAny(tag, " \t\r\n"); sp >= 0 {
			name = tag[:sp]
		}
		if !hasXMLLocalName(name, localName) {
			pos = gt + 1
			continue
		}
		if selfClosing {
			pos = gt + 1
			continue
		}
		closeRel := bytes.Index(out[gt+1:], append(append([]byte("</"), name...), '>'))
		if closeRel < 0 {
			pos = gt + 1
			continue
		}
		closeStart := gt + 1 + closeRel
		closeEnd := closeStart + len("</") + len(name) + 1
		for p := gt + 1; p < closeStart; p++ {
			out[p] = '0'
		}
		pos = closeEnd
	}
	return out
}

func hasXMLLocalName(tagName, localName []byte) bool {
	if bytes.Equal(tagName, localName) {
		return true
	}
	return bytes.HasSuffix(tagName, append([]byte{':'}, localName...))
}
