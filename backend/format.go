package backend

import (
	"fmt"
	"html"
	"html/template"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/text/language"
	"golang.org/x/text/message"

	"vera-app/backend/currency"
)

var rupiahPrinter = message.NewPrinter(language.Indonesian)

func formatRupiah(amount uint64) string {
	return rupiahPrinter.Sprintf("%d", amount)
}

func formatSignedRupiah(amount int64) string {
	return rupiahPrinter.Sprintf("%d", amount)
}

func formatMoney(code string, amount uint64) string {
	return currency.FormatAmount(code, amount)
}

func formatSignedMoney(code string, amount int64) string {
	return currency.FormatSignedAmount(code, amount)
}

func formatDescription(raw string) template.HTML {
	main, bullets := splitDescriptionLines(raw)

	var b strings.Builder

	if main != "" {
		b.WriteString(`<div class="desc-main">`)
		b.WriteString(html.EscapeString(main))
		b.WriteString(`</div>`)
	}

	if len(bullets) > 0 {
		b.WriteString(`<ul class="desc-subitems">`)
		for _, item := range bullets {
			b.WriteString(`<li>`)
			b.WriteString(html.EscapeString(item))
			b.WriteString(`</li>`)
		}
		b.WriteString(`</ul>`)
	}

	if b.Len() == 0 {
		return template.HTML(html.EscapeString(raw))
	}

	return template.HTML(b.String())
}

func splitDescriptionLines(raw string) (main string, lines []string) {
	clean := strings.ReplaceAll(raw, "\r\n", "\n")

	mainParts := make([]string, 0)
	bullets := make([]string, 0)

	for _, line := range strings.Split(clean, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}

		if strings.HasPrefix(trimmed, "- ") {
			item := strings.TrimSpace(strings.TrimPrefix(trimmed, "- "))
			if item != "" {
				bullets = append(bullets, item)
			}
			continue
		}

		mainParts = append(mainParts, trimmed)
	}

	return strings.Join(mainParts, " "), bullets
}

func formatDescriptionMain(raw string) template.HTML {
	main, _ := splitDescriptionLines(raw)
	if main == "" {
		return template.HTML("")
	}
	return template.HTML(`<div class="desc-main">` + html.EscapeString(main) + `</div>`)
}

func FormatLeadTime(years, months, weeks, days uint8) string {
	units := []struct {
		count    uint8
		singular string
		plural   string
	}{
		{years, "Year", "Years"},
		{months, "Month", "Months"},
		{weeks, "Week", "Weeks"},
		{days, "Day", "Days"},
	}
	segments := make([]string, 0, len(units))
	for _, unit := range units {
		if unit.count == 0 {
			continue
		}
		word := unit.plural
		if unit.count == 1 {
			word = unit.singular
		}
		segments = append(segments, strconv.Itoa(int(unit.count))+" "+word)
	}
	switch len(segments) {
	case 0:
		return "-"
	case 1:
		return segments[0]
	case 2:
		return segments[0] + " and " + segments[1]
	default:
		return strings.Join(segments[:len(segments)-1], ", ") + ", and " + segments[len(segments)-1]
	}
}

const maxExportSubjectRunes = 60

func BuildExportFilename(quoteNumber string, revision uint16, subject string) string {
	cleaned := strings.Map(func(r rune) rune {
		switch r {
		case '/', '\\', ':', '*', '?', '"', '<', '>', '|':
			return '_'
		}
		if unicode.IsControl(r) {
			return '_'
		}
		return r
	}, strings.TrimSpace(subject))
	cleaned = strings.Join(strings.Fields(cleaned), " ")
	runes := []rune(cleaned)
	if len(runes) > maxExportSubjectRunes {
		cut := runes[:maxExportSubjectRunes]
		if lastSpace := strings.LastIndex(string(cut), " "); lastSpace > 0 {
			cut = cut[:lastSpace]
		}
		cleaned = strings.TrimSpace(string(cut))
	}
	if cleaned == "" {
		cleaned = "Quotation"
	}
	if revision > 0 {
		return fmt.Sprintf("Arcon_Quotation_%s_Rev.%d_%s.pdf", quoteNumber, revision, cleaned)
	}
	return fmt.Sprintf("Arcon_Quotation_%s_%s.pdf", quoteNumber, cleaned)
}
