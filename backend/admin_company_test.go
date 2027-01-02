package backend

import (
	"encoding/json"
	"net/http"
	"reflect"
	"sort"
	"strings"
	"testing"
)

func companyProfileWireKey(field string) (string, bool) {
	if field == "HasLogo" {
		return "", false
	}
	if field == "TaxID" {
		return "taxId", true
	}
	return strings.ToLower(field[:1]) + field[1:], true
}

func TestUpdateCompanyProfileSendsEveryField(t *testing.T) {
	var gotBody map[string]any
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/company" {
			t.Errorf("path = %s; want /v1/admin/company", request.URL.Path)
		}
		if request.Method != http.MethodPut {
			t.Errorf("method = %s; want PUT", request.Method)
		}
		var body map[string]any
		if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
			t.Errorf("decode PUT body: %v", err)
		}
		gotBody = body
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"legalName": "PT Arcon Penta Persada", "address": "Jl. Merdeka 1, Jakarta",
			"phone": "+62-21-5550192", "email": "admin@arconpentapersada.co.id",
			"taxId": "01.234.567.8-901.234", "hasLogo": true, "currency": "USD",
			"canonicalUoM": "Lot",
			"themeQDeep":   "#111111", "themeQAccent": "#222222",
			"themeQSoft": "#333333", "themeQInk": "#444444",
			"themePDeep": "#555555", "themePAccent": "#666666",
			"themePSoft": "#777777", "themePInk": "#888888",
		})
	})

	input := CompanyProfile{
		LegalName: "sentinel:LegalName", Address: "sentinel:Address",
		Phone: "sentinel:Phone", Email: "sentinel:Email", TaxID: "sentinel:TaxID",
		Currency:     "sentinel:Currency",
		CanonicalUoM: "sentinel:CanonicalUoM",
		ThemeQDeep:   "sentinel:ThemeQDeep", ThemeQAccent: "sentinel:ThemeQAccent",
		ThemeQSoft: "sentinel:ThemeQSoft", ThemeQInk: "sentinel:ThemeQInk",
		ThemePDeep: "sentinel:ThemePDeep", ThemePAccent: "sentinel:ThemePAccent",
		ThemePSoft: "sentinel:ThemePSoft", ThemePInk: "sentinel:ThemePInk",
		ApprovalRequired: true,
		HasLogo:          true,
	}
	api := NewAdminAPI()
	updated, err := api.UpdateCompanyProfile(input)
	if err != nil {
		t.Fatalf("UpdateCompanyProfile failed: %v", err)
	}
	if updated.LegalName != "PT Arcon Penta Persada" {
		t.Errorf("updated.LegalName = %q; want the stubbed echo (response decode broken?)", updated.LegalName)
	}
	if gotBody == nil {
		t.Fatal("stub captured no PUT body")
	}

	expected := map[string]string{}
	typ := reflect.TypeOf(CompanyProfile{})
	for i := 0; i < typ.NumField(); i++ {
		field := typ.Field(i).Name
		wire, ok := companyProfileWireKey(field)
		if !ok {
			continue
		}
		expected[wire] = field
	}

	var missing []string
	for wire, field := range expected {
		if _, present := gotBody[wire]; !present {
			missing = append(missing, "CompanyProfile."+field+" (wire "+quote(wire)+")")
		}
	}
	sort.Strings(missing)
	if len(missing) > 0 {
		t.Errorf("UpdateCompanyProfile dropped [%s] from the PUT body. "+
			"The endpoint full-replaces, so each missing field's column is cleared on every save.",
			strings.Join(missing, ", "))
	}

	var extra []string
	for wire := range gotBody {
		if _, want := expected[wire]; !want {
			extra = append(extra, quote(wire))
		}
	}
	sort.Strings(extra)
	if len(extra) > 0 {
		t.Errorf("UpdateCompanyProfile sent unexpected wire keys [%s]; "+
			"the map drifted from CompanyProfile. Check for a renamed field.",
			strings.Join(extra, ", "))
	}

	for wire, field := range expected {
		raw, present := gotBody[wire]
		if !present {
			continue
		}
		if field == "ApprovalRequired" {
			if raw != true {
				t.Errorf("wire key %s carried %v; want the CompanyProfile.%s value",
					quote(wire), raw, field)
			}
			continue
		}
		if raw != "sentinel:"+field {
			t.Errorf("wire key %s carried %v; want the CompanyProfile.%s value",
				quote(wire), raw, field)
		}
	}

	if _, present := gotBody["hasLogo"]; present {
		t.Error(`wire carries "hasLogo": UpdateCompanyProfile must not send it. ` +
			`the store recomputes HasLogo from logo_bytes`)
	}
}

func quote(s string) string {
	return `"` + s + `"`
}
