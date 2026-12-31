package backend

import (
	"embed"
	"encoding/base64"
	"fmt"
	"html/template"
	"reflect"
	"strings"
	"sync"
	texttemplate "text/template"

	gpdfrender "vera-app/backend/render/gpdf"
	"vera-app/backend/render/quotation"
)

//go:embed assets/*
var backAssets embed.FS

//go:embed template/html/*
var htmlTemplate embed.FS

//go:embed template/css/*
var cssTemplate embed.FS

type snapshotFontSet struct {
	regular     []byte
	bold        []byte
	baseRunes   map[rune]bool
	baseRegular string
	baseBold    string
}

var snapshotFonts struct {
	once sync.Once
	set  snapshotFontSet
	err  error
}

func BakedInLogo() ([]byte, error) {
	logoBytes, err := backAssets.ReadFile("assets/arcon-logo.png")
	if err != nil {
		return nil, fmt.Errorf("load logo asset: %w", err)
	}
	return logoBytes, nil
}

func loadSnapshotFonts() (snapshotFontSet, error) {
	snapshotFonts.once.Do(func() {
		regular, err := backAssets.ReadFile("assets/inter-medium.ttf")
		if err != nil {
			snapshotFonts.err = fmt.Errorf("load regular font asset: %w", err)
			return
		}
		bold, err := backAssets.ReadFile("assets/inter-bold.ttf")
		if err != nil {
			snapshotFonts.err = fmt.Errorf("load bold font asset: %w", err)
			return
		}
		baseRunes := make(map[rune]bool)
		for _, span := range [][2]rune{
			{0x20, 0x7E},
			{0xA0, 0xFF},
			{0x100, 0x24F},
			{0x2000, 0x206F},
			{0x20A0, 0x20CF},
		} {
			for r := span[0]; r <= span[1]; r++ {
				baseRunes[r] = true
			}
		}
		snapshotFonts.set = snapshotFontSet{
			regular:     regular,
			bold:        bold,
			baseRunes:   baseRunes,
			baseRegular: snapshotFontBase64(regular, baseRunes),
			baseBold:    snapshotFontBase64(bold, baseRunes),
		}
	})
	if snapshotFonts.err != nil {
		return snapshotFontSet{}, snapshotFonts.err
	}
	return snapshotFonts.set, nil
}

func snapshotFontBase64(data []byte, runes map[rune]bool) string {
	subset, err := gpdfrender.SubsetTrueType(data, runes)
	if err != nil {
		return base64.StdEncoding.EncodeToString(data)
	}
	return base64.StdEncoding.EncodeToString(subset)
}

func collectSnapshotRunes(runes map[rune]bool, value reflect.Value) {
	if !value.IsValid() {
		return
	}
	switch value.Kind() {
	case reflect.String:
		for _, r := range value.String() {
			runes[r] = true
		}
	case reflect.Struct:
		for i := 0; i < value.NumField(); i++ {
			field := value.Field(i)
			if !field.CanInterface() {
				continue
			}
			collectSnapshotRunes(runes, field)
		}
	case reflect.Slice, reflect.Array:
		for i := 0; i < value.Len(); i++ {
			item := value.Index(i)
			if !item.CanInterface() {
				continue
			}
			collectSnapshotRunes(runes, item)
		}
	case reflect.Map:
		iter := value.MapRange()
		for iter.Next() {
			key := iter.Key()
			if key.CanInterface() {
				collectSnapshotRunes(runes, key)
			}
			item := iter.Value()
			if item.CanInterface() {
				collectSnapshotRunes(runes, item)
			}
		}
	}
}

func (q *Quotation) updateSnapshotFonts() error {
	set, err := loadSnapshotFonts()
	if err != nil {
		return err
	}
	extra := make(map[rune]bool)
	collectSnapshotRunes(extra, reflect.ValueOf(q.Data))
	for _, label := range q.units {
		for _, r := range label {
			extra[r] = true
		}
	}
	for r := range extra {
		if set.baseRunes[r] {
			delete(extra, r)
		}
	}
	if len(extra) == 0 {
		q.Data.FontRegularBase64 = set.baseRegular
		q.Data.FontBoldBase64 = set.baseBold
		return nil
	}
	runes := make(map[rune]bool, len(set.baseRunes)+len(extra))
	for r := range set.baseRunes {
		runes[r] = true
	}
	for r := range extra {
		runes[r] = true
	}
	q.Data.FontRegularBase64 = snapshotFontBase64(set.regular, runes)
	q.Data.FontBoldBase64 = snapshotFontBase64(set.bold, runes)
	return nil
}

func readTemplate(q *Quotation) error {
	cssContent, err := cssTemplate.ReadFile("template/css/template-fixed.css")
	if err != nil {
		return fmt.Errorf("load css template: %w", err)
	}

	htmlContent, err := htmlTemplate.ReadFile("template/html/template-fixed.html")
	if err != nil {
		return fmt.Errorf("load html template: %w", err)
	}

	logoBytes, err := backAssets.ReadFile("assets/arcon-logo.png")
	if err != nil {
		return fmt.Errorf("load logo asset: %w", err)
	}

	htmlTmpl, err := template.New("quotation").Funcs(template.FuncMap{
		"priceSizePx": quotation.PriceSizePx,
	}).Parse(string(htmlContent))
	if err != nil {
		return fmt.Errorf("parse quotation template: %w", err)
	}

	if err := q.updateSnapshotFonts(); err != nil {
		return err
	}

	cssTmpl, err := texttemplate.New("css").Parse(string(cssContent))
	if err != nil {
		return fmt.Errorf("parse css template: %w", err)
	}

	var cssBuf strings.Builder
	q.resolvePalette()
	if err := cssTmpl.Execute(&cssBuf, q.Data); err != nil {
		return fmt.Errorf("execute css template: %w", err)
	}

	q.cssTemplate = cssTmpl
	q.Data.CustomCSS = template.CSS(cssBuf.String())
	q.Data.HtmlTemplate = htmlTmpl
	q.Data.LogoBase64 = base64.StdEncoding.EncodeToString(logoBytes)

	return nil
}
