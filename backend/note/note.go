package note

import (
	"fmt"
	"html"
	"strings"
)

type Kind int

const (
	Paragraph Kind = iota
	Bullets
	Numbers
)

type Document struct {
	Blocks []Block
}

type Block struct {
	Kind  Kind
	Start int
	Items []Item
}

type Item struct {
	Lines []Line
}

type Line []Span

type Span struct {
	Text   string
	Bold   bool
	Italic bool
}

func Parse(source string) Document {
	source = strings.ReplaceAll(source, "\r\n", "\n")
	source = strings.ReplaceAll(source, "\r", "\n")

	var doc Document
	var paragraph []Line
	var list *Block

	flushParagraph := func() {
		if len(paragraph) == 0 {
			return
		}
		doc.Blocks = append(doc.Blocks, Block{
			Kind:  Paragraph,
			Start: 1,
			Items: []Item{{Lines: paragraph}},
		})
		paragraph = nil
	}
	flushList := func() {
		if list != nil && len(list.Items) > 0 {
			doc.Blocks = append(doc.Blocks, *list)
		}
		list = nil
	}

	for _, raw := range strings.Split(source, "\n") {
		line := strings.TrimRight(raw, " \t")
		if strings.TrimSpace(line) == "" {
			flushParagraph()
			flushList()
			continue
		}
		if text, ok := bulletText(line); ok {
			flushParagraph()
			if list == nil || list.Kind != Bullets {
				flushList()
				list = &Block{Kind: Bullets, Start: 1}
			}
			if spans := parseInline(text); len(spans) > 0 {
				list.Items = append(list.Items, Item{Lines: []Line{spans}})
			}
			continue
		}
		if number, text, ok := numberedText(line); ok {
			flushParagraph()
			if list == nil || list.Kind != Numbers {
				flushList()
				list = &Block{Kind: Numbers, Start: number}
			}
			if spans := parseInline(text); len(spans) > 0 {
				list.Items = append(list.Items, Item{Lines: []Line{spans}})
			}
			continue
		}
		flushList()
		paragraph = append(paragraph, parseInline(strings.TrimSpace(line)))
	}
	flushParagraph()
	flushList()
	return doc
}

func bulletText(line string) (string, bool) {
	if line == "-" {
		return "", true
	}
	if !strings.HasPrefix(line, "- ") {
		return "", false
	}
	return strings.TrimSpace(line[2:]), true
}

func numberedText(line string) (int, string, bool) {
	i := 0
	for i < len(line) && line[i] >= '0' && line[i] <= '9' {
		i++
	}
	if i == 0 || i >= len(line) || line[i] != '.' {
		return 0, "", false
	}
	if i+1 >= len(line) || (line[i+1] != ' ' && line[i+1] != '\t') {
		return 0, "", false
	}
	number := 0
	for _, c := range line[:i] {
		number = number*10 + int(c-'0')
	}
	if number < 1 {
		return 0, "", false
	}
	return number, strings.TrimSpace(line[i+1:]), true
}

func parseInline(text string) []Span {
	var spans []Span
	add := func(value string, bold, italic bool) {
		if value == "" {
			return
		}
		if n := len(spans); n > 0 && spans[n-1].Bold == bold && spans[n-1].Italic == italic {
			spans[n-1].Text += value
			return
		}
		spans = append(spans, Span{Text: value, Bold: bold, Italic: italic})
	}

	start := 0
	for i := 0; i < len(text); {
		if strings.HasPrefix(text[i:], "**") {
			if j := strings.Index(text[i+2:], "**"); j > 0 {
				content := text[i+2 : i+2+j]
				if emphasizable(content) {
					add(text[start:i], false, false)
					add(content, true, false)
					i += 2 + j + 2
					start = i
					continue
				}
			}
		}
		if text[i] == '*' || text[i] == '_' {
			marker := text[i]
			if j := strings.IndexByte(text[i+1:], marker); j > 0 {
				content := text[i+1 : i+1+j]
				closed := i + 1 + j + 1
				boundaryOK := marker != '_' || (wordBoundaryBefore(text, i) && wordBoundaryAfter(text, closed))
				notBoldMarker := !strings.HasPrefix(text[i+1:], string(marker))
				if boundaryOK && notBoldMarker && emphasizable(content) {
					add(text[start:i], false, false)
					add(content, false, true)
					i = closed
					start = i
					continue
				}
			}
		}
		i++
	}
	add(text[start:], false, false)
	return spans
}

func emphasizable(content string) bool {
	return content != "" && content == strings.TrimSpace(content)
}

func wordBoundaryBefore(text string, i int) bool {
	return i == 0 || !isWordByte(text[i-1])
}

func wordBoundaryAfter(text string, i int) bool {
	return i >= len(text) || !isWordByte(text[i])
}

func isWordByte(c byte) bool {
	return c == '_' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
}

func (d Document) HTML() string {
	var b strings.Builder
	for _, block := range d.Blocks {
		switch block.Kind {
		case Paragraph:
			if len(block.Items) == 0 {
				continue
			}
			b.WriteString("<p>")
			writeItem(&b, block.Items[0])
			b.WriteString("</p>")
		case Bullets:
			b.WriteString("<ul>")
			for _, item := range block.Items {
				b.WriteString("<li>")
				writeItem(&b, item)
				b.WriteString("</li>")
			}
			b.WriteString("</ul>")
		case Numbers:
			if block.Start == 1 {
				b.WriteString("<ol>")
			} else {
				fmt.Fprintf(&b, `<ol start="%d">`, block.Start)
			}
			for _, item := range block.Items {
				b.WriteString("<li>")
				writeItem(&b, item)
				b.WriteString("</li>")
			}
			b.WriteString("</ol>")
		}
	}
	return b.String()
}

func writeItem(b *strings.Builder, item Item) {
	for i, line := range item.Lines {
		if i > 0 {
			b.WriteString("<br>")
		}
		for _, span := range line {
			text := html.EscapeString(span.Text)
			switch {
			case span.Bold:
				b.WriteString("<strong>")
				b.WriteString(text)
				b.WriteString("</strong>")
			case span.Italic:
				b.WriteString("<em>")
				b.WriteString(text)
				b.WriteString("</em>")
			default:
				b.WriteString(text)
			}
		}
	}
}

func HTML(source string) string {
	return Parse(source).HTML()
}
