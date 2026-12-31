package backend

import (
	"testing"

	gpdffont "github.com/gpdf-dev/gpdf/pdf/font"

	"vera-app/backend/currency"
)

func TestCatalogueSymbolsAreInTheEmbeddedFaces(t *testing.T) {
	faces := map[string]string{
		"regular": "assets/inter-medium.ttf",
		"bold":    "assets/inter-bold.ttf",
	}
	parsed := make(map[string]*gpdffont.TrueTypeFont, len(faces))
	for name, path := range faces {
		raw, err := backAssets.ReadFile(path)
		if err != nil {
			t.Fatalf("load embedded face %s (%s): %v", name, path, err)
		}
		face, err := gpdffont.ParseTrueType(raw)
		if err != nil {
			t.Fatalf("parse embedded face %s (%s): %v", name, path, err)
		}
		parsed[name] = face
	}
	for _, code := range currency.Codes() {
		info, ok := currency.Lookup(code)
		if !ok {
			t.Errorf("code %s is listed but has no catalogue entry", code)
			continue
		}
		for _, r := range info.Symbol {
			for name, face := range parsed {
				if face.GlyphID(r) == 0 {
					t.Errorf("code %s symbol rune %q (U+%04X) has no glyph in the embedded %s face; it would print as .notdef",
						code, r, r, name)
				}
			}
		}
	}
}
