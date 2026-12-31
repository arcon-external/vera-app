package api

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"testing"

	"vera-app/backend/store"
)

func companyUnitWireKey(field string) (string, bool) {
	switch field {
	case "SortOrder":
		return "", false
	}
	return strings.ToLower(field), true
}

func TestCompanyUnitsDTOCarriesEveryField(t *testing.T) {
	var units []store.CompanyUnit
	var want []map[string]string
	for i := 0; i < 2; i++ {
		var unit store.CompanyUnit
		unit.SortOrder = i + 1
		rowWant := map[string]string{}
		typ := reflect.TypeOf(store.CompanyUnit{})
		value := reflect.ValueOf(&unit).Elem()
		for f := 0; f < typ.NumField(); f++ {
			field := typ.Field(f)
			wire, onWire := companyUnitWireKey(field.Name)
			if !onWire {
				continue
			}
			sentinel := fmt.Sprintf("row%d:%s", i, field.Name)
			switch field.Type.Kind() {
			case reflect.String:
				value.Field(f).SetString(sentinel)
			default:
				t.Fatalf("store.CompanyUnit.%s is a %s; this guard carries string "+
					"sentinels only. Give the field a sentinel before adding it "+
					"to the struct.", field.Name, field.Type)
			}
			rowWant[wire] = field.Name
		}
		units = append(units, unit)
		want = append(want, rowWant)
	}

	dto := companyUnitsDTO(units)
	if len(dto) != 1 {
		t.Errorf("companyUnitsDTO returned %d top-level keys; want exactly 1 (\"units\")", len(dto))
	}
	raw, present := dto["units"]
	if !present {
		t.Fatal(`companyUnitsDTO returned no "units" key; this guard proves nothing`)
	}
	rows, ok := raw.([]map[string]any)
	if !ok {
		t.Fatalf(`dto["units"] is %T; want []map[string]any`, raw)
	}
	if len(rows) != len(units) {
		t.Fatalf("dto carried %d rows; want %d", len(rows), len(units))
	}

	var missing, wrong, extra []string
	for rowIndex, row := range rows {
		for wire, field := range want[rowIndex] {
			sentinel := fmt.Sprintf("row%d:%s", rowIndex, field)
			got, present := row[wire]
			if !present {
				missing = append(missing, fmt.Sprintf("row %d: store.CompanyUnit.%s (wire %q)", rowIndex, field, wire))
				continue
			}
			if !reflect.DeepEqual(got, sentinel) {
				wrong = append(wrong, fmt.Sprintf("row %d: wire %q carried %v; want the "+
					"store.CompanyUnit.%s value %q", rowIndex, wire, got, field, sentinel))
			}
		}
		for wire := range row {
			if _, expected := want[rowIndex][wire]; !expected {
				extra = append(extra, fmt.Sprintf("row %d: %q", rowIndex, wire))
			}
		}
	}
	sort.Strings(missing)
	if len(missing) > 0 {
		t.Errorf("companyUnitsDTO rows are missing [%s].\n\n"+
			"The desktop decodes a missing key as the zero value, its readers pass \"\" "+
			"on, and the next save writes \"\" over the column. A key missing here is a "+
			"wipe by round trip, not a formatting bug.", strings.Join(missing, ", "))
	}
	sort.Strings(wrong)
	if len(wrong) > 0 {
		t.Errorf("companyUnitsDTO carried a value under the wrong key:\n  %s\n\n"+
			"The wire keys are derived from the Go field names, so this is a "+
			"copy-paste swap in companyUnitsDTO.", strings.Join(wrong, "\n  "))
	}
	sort.Strings(extra)
	if len(extra) > 0 {
		t.Errorf("companyUnitsDTO rows carry [%s], which no CompanyUnit field maps to.\n\n"+
			"SortOrder is the deliberate missing member: the ordered array IS the "+
			"order contract, and a redundant number on the wire could drift from it. "+
			"Any other extra key means the DTO drifted from the struct.",
			strings.Join(extra, ", "))
	}
}

func TestCompanyUnitsDTORoundTripsThroughJSON(t *testing.T) {
	units := []store.CompanyUnit{
		{Value: "Lot", Label: "Lot", SortOrder: 1},
		{Value: "m2", Label: "m²", SortOrder: 7},
		{Value: "Quarter", Label: "Quarter", SortOrder: 14},
	}
	body, err := json.Marshal(companyUnitsDTO(units))
	if err != nil {
		t.Fatalf("marshal companyUnitsDTO: %v", err)
	}
	var decoded struct {
		Units []struct {
			Value string `json:"value"`
			Label string `json:"label"`
		} `json:"units"`
	}
	if err := json.Unmarshal(body, &decoded); err != nil {
		t.Fatalf("unmarshal companyUnitsDTO output: %v", err)
	}
	if len(decoded.Units) != len(units) {
		t.Fatalf("decoded %d units; want %d", len(decoded.Units), len(units))
	}
	for i, unit := range units {
		if decoded.Units[i].Value != unit.Value || decoded.Units[i].Label != unit.Label {
			t.Errorf("unit %d round-tripped as %+v; want value %q label %q",
				i, decoded.Units[i], unit.Value, unit.Label)
		}
	}
}
