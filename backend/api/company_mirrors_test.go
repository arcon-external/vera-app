package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
)

func companyProfileWireKey(field string) (string, bool) {
	switch field {
	case "LogoBytes", "LogoMime", "LogoPath":
		return "", false
	case "HasLogo":
		return "hasLogo", true
	case "TaxID":
		return "taxId", true
	}
	return strings.ToLower(field[:1]) + field[1:], true
}

func companyProfileIsWritable(field string) bool {
	switch field {
	case "HasLogo", "LogoBytes", "LogoMime", "LogoPath":
		return false
	}
	return true
}

type wireExpectation struct {
	field string
	value any
}

func markCompanyProfile(t *testing.T, target *store.CompanyProfile) map[string]wireExpectation {
	t.Helper()
	sentinels := map[string]wireExpectation{}
	typ := reflect.TypeOf(store.CompanyProfile{})
	value := reflect.ValueOf(target).Elem()
	for i := 0; i < typ.NumField(); i++ {
		field := typ.Field(i)
		wire, onWire := companyProfileWireKey(field.Name)
		if !onWire {
			continue
		}
		switch field.Type.Kind() {
		case reflect.String:
			value.Field(i).SetString(field.Name)
		case reflect.Bool:
			value.Field(i).SetBool(true)
		default:
			t.Fatalf("CompanyProfile.%s is a %s, and this guard carries string "+
				"and bool sentinels only. Give the field a sentinel before adding "+
				"it to the struct.", field.Name, field.Type)
		}
		sentinels[wire] = wireExpectation{field: field.Name, value: value.Field(i).Interface()}
	}
	return sentinels
}

func TestCompanyDTOCarriesEveryField(t *testing.T) {
	var profile store.CompanyProfile
	want := markCompanyProfile(t, &profile)

	dto := companyDTO(profile)
	if len(dto) == 0 {
		t.Fatal("companyDTO returned no keys; this guard proves nothing")
	}

	var missing, wrong []string
	for wire, expected := range want {
		got, present := dto[wire]
		if !present {
			missing = append(missing, fmt.Sprintf("CompanyProfile.%s (wire %q)", expected.field, wire))
			continue
		}
		if !reflect.DeepEqual(got, expected.value) {
			wrong = append(wrong, valueMismatch(wire, expected.field, got, expected.value))
		}
	}
	sort.Strings(missing)
	if len(missing) > 0 {
		t.Errorf("companyDTO is missing [%s].\n\n"+
			"The desktop decodes a missing key as the zero value, its readers pass \"\" "+
			"on, and the next save writes \"\" over the column. A key missing here is a "+
			"wipe by round trip, not a formatting bug.",
			strings.Join(missing, ", "))
	}
	sort.Strings(wrong)
	if len(wrong) > 0 {
		t.Errorf("companyDTO carried a field's value under another field's key:\n  %s\n\n"+
			"The wire keys are derived from the Go field names, so this is a copy-paste "+
			"swap in the DTO.", strings.Join(wrong, "\n  "))
	}

	var extra []string
	for wire := range dto {
		if _, expected := want[wire]; !expected {
			extra = append(extra, wire)
		}
	}
	sort.Strings(extra)
	if len(extra) > 0 {
		t.Errorf("companyDTO carries [%s], which no CompanyProfile field maps to.\n\n"+
			"The DTO drifted from the struct. Check for a renamed field.",
			strings.Join(extra, ", "))
	}
}

func TestUpdateCompanyProfileBindsEveryField(t *testing.T) {
	var profile store.CompanyProfile
	want := markCompanyProfile(t, &profile)
	body, err := json.Marshal(wireBody(want))
	if err != nil {
		t.Fatalf("marshal sentinel body: %v", err)
	}

	recorder := &bindRecorder{inner: &echo.DefaultBinder{}}
	instance := echo.New()
	instance.Binder = recorder
	request := httptest.NewRequest(http.MethodPut, "/v1/admin/company", strings.NewReader(string(body)))
	request.Header.Set("Content-Type", "application/json")
	context := instance.NewContext(request, httptest.NewRecorder())
	context.Set("user", store.AuthUser{Role: "admin"})

	server := NewServer(&store.Store{}, nil, nil)
	if err := server.updateCompanyProfile(context); err != nil {
		t.Fatalf("updateCompanyProfile returned an error: %v", err)
	}

	if recorder.notAStruct {
		t.Fatal("the handler bound a value that was not a struct pointer. This guard " +
			"reads the bound struct through echo's binder, and until it sees a struct " +
			"again it proves nothing.")
	}
	if !recorder.sawStruct {
		t.Fatal("the handler bound nothing this recorder could see. Either it stopped " +
			"binding a request struct or echo's binder changed shape, and until this " +
			"guard reads the real struct it proves nothing.")
	}

	var missing, wrong []string
	for wire, expected := range want {
		if !companyProfileIsWritable(expected.field) {
			continue
		}
		bound, present := recorder.fields[wire]
		if !present {
			missing = append(missing, fmt.Sprintf("CompanyProfile.%s (wire %q)", expected.field, wire))
			continue
		}
		if !reflect.DeepEqual(bound.value, expected.value) {
			wrong = append(wrong, valueMismatch(wire, expected.field, bound.value, expected.value))
		}
	}
	sort.Strings(missing)
	if len(missing) > 0 {
		t.Errorf("the PUT /v1/admin/company bind struct is missing [%s].\n\n"+
			"The endpoint full-replaces: a field it never binds is written as the zero "+
			"value, so the column is cleared on every save by an admin who touched "+
			"nothing in that section.", strings.Join(missing, ", "))
	}
	sort.Strings(wrong)
	if len(wrong) > 0 {
		t.Errorf("the bind struct read a value into the wrong field:\n  %s\n\n"+
			"The wire keys are derived from the Go field names, so this is a copy-paste "+
			"swap between the bind struct and companyDTO.", strings.Join(wrong, "\n  "))
	}

	var extra []string
	for wire, bound := range recorder.fields {
		if _, expected := want[wire]; !expected {
			extra = append(extra, fmt.Sprintf("%q (CompanyProfile.%s)", wire, bound.name))
		}
	}
	sort.Strings(extra)
	if len(extra) > 0 {
		t.Errorf("the bind struct declares [%s], which no CompanyProfile field maps "+
			"to.\n\nThe bind struct drifted from the struct. Check for a renamed field.",
			strings.Join(extra, ", "))
	}

	for wire, expected := range want {
		if companyProfileIsWritable(expected.field) {
			continue
		}
		if _, bound := recorder.fields[wire]; !bound {
			continue
		}
		t.Errorf("the bind struct now carries %q (CompanyProfile.%s), which is "+
			"read-only on the write path: the store recomputes HasLogo from "+
			"logo_bytes and the artwork rides the logo endpoints. Delete the "+
			"field or move the exception in companyProfileIsWritable.",
			wire, expected.field)
	}
}

func wireBody(want map[string]wireExpectation) map[string]any {
	body := make(map[string]any, len(want))
	for wire, expected := range want {
		body[wire] = expected.value
	}
	return body
}

func valueMismatch(wire, field string, got, want any) string {
	detail := fmt.Sprintf("wire %q carried %v; want the CompanyProfile.%s value %v",
		wire, got, field, want)
	if text, isText := got.(string); isText && text == "" {
		detail += "\n    (an empty value means the field was never bound: two struct fields " +
			"claiming the same json tag make encoding/json drop both)"
	}
	return detail
}

type boundField struct {
	name  string
	value any
}

type bindRecorder struct {
	inner echo.Binder

	sawStruct  bool
	notAStruct bool
	fields     map[string]boundField
}

func (r *bindRecorder) Bind(target any, context echo.Context) error {
	if err := r.inner.Bind(target, context); err != nil {
		return err
	}
	r.record(target)
	return nil
}

func (r *bindRecorder) record(target any) {
	if r.fields == nil {
		r.fields = map[string]boundField{}
	}
	typ := reflect.TypeOf(target)
	if typ == nil || typ.Kind() != reflect.Pointer || typ.Elem().Kind() != reflect.Struct {
		r.notAStruct = true
		return
	}
	r.sawStruct = true
	value := reflect.ValueOf(target).Elem()
	for i := 0; i < typ.Elem().NumField(); i++ {
		field := typ.Elem().Field(i)
		tag := jsonFieldKey(field)
		if tag == "" || tag == "-" {
			continue
		}
		r.fields[tag] = boundField{name: field.Name, value: value.Field(i).Interface()}
	}
}

func jsonFieldKey(field reflect.StructField) string {
	tag := field.Tag.Get("json")
	if tag == "" {
		return field.Name
	}
	if comma := strings.IndexByte(tag, ','); comma >= 0 {
		tag = tag[:comma]
	}
	return tag
}
