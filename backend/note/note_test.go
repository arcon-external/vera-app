package note

import (
	"strings"
	"testing"
)

func TestPlainTextKeepsItsLineBreaks(t *testing.T) {
	doc := Parse("Delivery is ex-works.\nInstallation by the customer.")
	if len(doc.Blocks) != 1 {
		t.Fatalf("plain note parsed into %d blocks; want 1", len(doc.Blocks))
	}
	if got := doc.Blocks[0].Kind; got != Paragraph {
		t.Fatalf("plain note block kind = %v; want Paragraph", got)
	}
	if got := len(doc.Blocks[0].Items[0].Lines); got != 2 {
		t.Fatalf("plain note has %d lines; want 2", got)
	}
	want := "<p>Delivery is ex-works.<br>Installation by the customer.</p>"
	if got := doc.HTML(); got != want {
		t.Errorf("plain note HTML drifted:\n got %q\nwant %q", got, want)
	}
}

func TestBlankLineSeparatesParagraphs(t *testing.T) {
	doc := Parse("First paragraph.\n\nSecond paragraph.")
	if len(doc.Blocks) != 2 {
		t.Fatalf("note parsed into %d blocks; want 2", len(doc.Blocks))
	}
	want := "<p>First paragraph.</p><p>Second paragraph.</p>"
	if got := doc.HTML(); got != want {
		t.Errorf("paragraph HTML drifted:\n got %q\nwant %q", got, want)
	}
}

func TestBoldAndItalicRenderAsStrongAndEm(t *testing.T) {
	doc := Parse("Please **confirm** access and *arrive early*.")
	want := "<p>Please <strong>confirm</strong> access and <em>arrive early</em>.</p>"
	if got := doc.HTML(); got != want {
		t.Errorf("inline HTML drifted:\n got %q\nwant %q", got, want)
	}

	underscore := Parse("Please _confirm_ access.")
	if got, want := underscore.HTML(), "<p>Please <em>confirm</em> access.</p>"; got != want {
		t.Errorf("underscore italic HTML drifted:\n got %q\nwant %q", got, want)
	}
}

func TestSpacedMarkersPrintLiterally(t *testing.T) {
	for _, source := range []string{"2 * 3 * 4", "a ** b ** c", "a _ b _ c"} {
		if got, want := Parse(source).HTML(), "<p>"+source+"</p>"; got != want {
			t.Errorf("source %q rendered %q; want it literal %q", source, got, want)
		}
	}
}

func TestUnmatchedMarkersPrintLiterally(t *testing.T) {
	for _, source := range []string{"2 * 3 = 6", "unclosed **bold", "snake_case_name"} {
		doc := Parse(source)
		if got, want := doc.HTML(), "<p>"+source+"</p>"; got != want {
			t.Errorf("source %q rendered %q; want it literal %q", source, got, want)
		}
	}
}

func TestBulletListRendersAsUL(t *testing.T) {
	doc := Parse("Before:\n- **First** item\n- Second item")
	want := "<p>Before:</p><ul><li><strong>First</strong> item</li><li>Second item</li></ul>"
	if got := doc.HTML(); got != want {
		t.Errorf("bullet HTML drifted:\n got %q\nwant %q", got, want)
	}
}

func TestNumberedListRenumbersFromItsFirstItem(t *testing.T) {
	doc := Parse("1. Notify security\n1. Log the visit")
	want := "<ol><li>Notify security</li><li>Log the visit</li></ol>"
	if got := doc.HTML(); got != want {
		t.Errorf("numbered HTML drifted:\n got %q\nwant %q", got, want)
	}
	if got := doc.Blocks[0].Start; got != 1 {
		t.Errorf("numbered list start = %d; want 1", got)
	}

	started := Parse("3. Third\n4. Fourth")
	if got, want := started.HTML(), `<ol start="3"><li>Third</li><li>Fourth</li></ol>`; got != want {
		t.Errorf("started list HTML drifted:\n got %q\nwant %q", got, want)
	}
	if got := started.Blocks[0].Start; got != 3 {
		t.Errorf("numbered list start = %d; want 3", got)
	}
}

func TestRawHTMLIsEscaped(t *testing.T) {
	source := `Delivery <script>alert("x")</script> & <b>bold</b>.`
	doc := Parse(source)
	html := doc.HTML()
	for _, raw := range []string{"<script>", "</script>", "<b>bold</b>"} {
		if strings.Contains(html, raw) {
			t.Errorf("raw markup %q survived into the note HTML", raw)
		}
	}
	want := `<p>Delivery &lt;script&gt;alert(&#34;x&#34;)&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt;.</p>`
	if html != want {
		t.Errorf("escaped HTML drifted:\n got %q\nwant %q", html, want)
	}
}

func TestCRLFAndOuterBlankLinesAreNormalized(t *testing.T) {
	want := Parse("Line one\nLine two").HTML()
	for _, source := range []string{"Line one\r\nLine two", "\nLine one\nLine two\n", "  \nLine one\nLine two\n\n"} {
		if got := Parse(source).HTML(); got != want {
			t.Errorf("source %q rendered %q; want %q", source, got, want)
		}
	}
}

func TestEmptySourceProducesNothing(t *testing.T) {
	for _, source := range []string{"", " ", "\n\t\n"} {
		doc := Parse(source)
		if len(doc.Blocks) != 0 {
			t.Errorf("source %q parsed into %d blocks; want none", source, len(doc.Blocks))
		}
		if html := doc.HTML(); html != "" {
			t.Errorf("source %q rendered %q; want nothing", source, html)
		}
	}
}

func TestEmptyListItemsAreDropped(t *testing.T) {
	doc := Parse("- First\n- \n- Third")
	if got, want := doc.HTML(), "<ul><li>First</li><li>Third</li></ul>"; got != want {
		t.Errorf("empty bullet HTML drifted:\n got %q\nwant %q", got, want)
	}
}
