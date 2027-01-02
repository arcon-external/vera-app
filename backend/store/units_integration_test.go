package store

import (
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
)

var companyUnitsSeeds = []string{
	"Lot", "Pc", "EA", "LS", "set", "meter", "m2", "m3",
	"Hour", "Day", "Week", "Month", "Year", "Quarter",
}

func TestCompanyUnitsSeededInOrder(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_seeds")
	ctx := testOrgCtx(t, database)

	units, err := database.GetCompanyUnits(ctx)
	if err != nil {
		t.Fatalf("get company units: %v", err)
	}
	if len(units) != len(companyUnitsSeeds) {
		t.Fatalf("got %d seeded units; want %d: %v", len(units), len(companyUnitsSeeds), units)
	}
	for i, want := range companyUnitsSeeds {
		if units[i].Value != want {
			t.Errorf("unit %d value = %q; want %q", i+1, units[i].Value, want)
		}
		if units[i].Label != want {
			t.Errorf("unit %d label = %q; want the seed value %q (value = label at seed time)",
				i+1, units[i].Label, want)
		}
		if units[i].SortOrder != i+1 {
			t.Errorf("unit %d sort_order = %d; want %d", i+1, units[i].SortOrder, i+1)
		}
	}

	profile, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile: %v", err)
	}
	if profile.CanonicalUoM != "Lot" {
		t.Errorf("fresh profile canonical unit = %q; want the migration default \"Lot\"",
			profile.CanonicalUoM)
	}
}

func TestCompanyUnitsRoundTripPreservesOrder(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_roundtrip")
	ctx := testOrgCtx(t, database)

	want := []CompanyUnit{
		{Value: "EA", Label: "each"},
		{Value: "Pc", Label: "piece"},
		{Value: "m2", Label: "m²"},
		{Value: "Lot", Label: "Lot"},
	}
	for i := range want {
		want[i].SortOrder = i + 1
	}
	updated, err := database.UpdateCompanyUnits(ctx, want, "")
	if err != nil {
		t.Fatalf("update company units: %v", err)
	}
	if !reflect.DeepEqual(updated, want) {
		t.Errorf("update returned %+v; want %+v", updated, want)
	}

	got, err := database.GetCompanyUnits(ctx)
	if err != nil {
		t.Fatalf("get company units: %v", err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("read-back == %+v; want %+v (order and labels must survive)", got, want)
	}
	for i, unit := range got {
		if unit.SortOrder != i+1 {
			t.Errorf("unit %d sort_order = %d; want array position %d", i+1, unit.SortOrder, i+1)
		}
	}
}

func TestCompanyUnitsRejectsInvalidInput(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_rejects")
	ctx := testOrgCtx(t, database)

	cases := []struct {
		name  string
		units []CompanyUnit
		want  string
	}{
		{"empty list", nil, "at least one unit"},
		{"empty value", []CompanyUnit{{Value: "", Label: "Lot"}}, `unit 1: value is required`},
		{"value too long", []CompanyUnit{{Value: "verylongunitname", Label: "x"}}, `unit 1: value "verylongunitname" is too long`},
		{"unshaped value", []CompanyUnit{{Value: "m²", Label: "m²"}}, `unit 1: value "m²" is not shaped like a unit label`},
		{"value with a space", []CompanyUnit{{Value: "two words", Label: "two words"}}, `unit 1: value "two words" is not shaped like a unit label`},
		{"empty label", []CompanyUnit{{Value: "Lot", Label: " "}}, `unit 1: label is required`},
		{"label too long", []CompanyUnit{{Value: "Lot", Label: strings.Repeat("x", 21)}}, `unit 1: label "xxxxxxxxxxxxxxxxxxxxx" is too long`},
		{"case-insensitive duplicate", []CompanyUnit{{Value: "Pc", Label: "Pc"}, {Value: "PC", Label: "PC"}}, `unit 2: value "PC" duplicates an earlier unit`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := database.UpdateCompanyUnits(ctx, tc.units, "")
			if err == nil {
				t.Fatal("update company units succeeded; want a validation error")
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Errorf("error = %q; want it to contain %q", err.Error(), tc.want)
			}
		})
	}
}

func TestCanonicalUnitMustSurviveListReplacement(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_canonical_survives")
	ctx := testOrgCtx(t, database)

	if _, err := database.UpdateCompanyProfile(ctx, CompanyProfile{
		LegalName:    "PT Arcon Penta Persada",
		CanonicalUoM: "Pc",
	}); err != nil {
		t.Fatalf("set canonical unit to Pc: %v", err)
	}

	_, err := database.UpdateCompanyUnits(ctx, []CompanyUnit{
		{Value: "Lot", Label: "Lot"},
		{Value: "EA", Label: "EA"},
	}, "")
	if err == nil {
		t.Fatal("replacing the list without the canonical unit succeeded; want a refusal")
	}
	if !strings.Contains(err.Error(), `the canonical unit "Pc" must stay on the list`) {
		t.Errorf("error = %q; want it to name the canonical unit", err.Error())
	}
}

func TestCanonicalUnitUpdateAndEmptyKeepsStored(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_canonical_update")
	ctx := testOrgCtx(t, database)

	if _, err := database.UpdateCompanyProfile(ctx, CompanyProfile{
		LegalName:    "PT Arcon Penta Persada",
		CanonicalUoM: "lot",
	}); err == nil || !strings.Contains(err.Error(),
		`company canonical unit "lot" is not on the company's unit list`) {
		t.Fatalf("lowercase canonical: err = %v; want a refusal naming the unit", err)
	}

	if _, err := database.UpdateCompanyProfile(ctx, CompanyProfile{
		LegalName:    "PT Arcon Penta Persada",
		CanonicalUoM: "m2",
	}); err != nil {
		t.Fatalf("set canonical unit to m2: %v", err)
	}

	updated, err := database.UpdateCompanyProfile(ctx, CompanyProfile{
		LegalName: "PT Arcon Penta Persada (renamed)",
	})
	if err != nil {
		t.Fatalf("update profile with empty canonical: %v", err)
	}
	if updated.CanonicalUoM != "m2" {
		t.Errorf("empty canonical moved the stored value to %q; want it kept \"m2\"",
			updated.CanonicalUoM)
	}
}

func TestCompanyUnitsForeignKeyRefusesCanonicalRemoval(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_fk")
	ctx := testOrgCtx(t, database)

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	profile, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.company_uom WHERE value = $1`, database.configSchema()), profile.CanonicalUoM); err == nil {
		t.Fatalf("deleting the canonical unit %q directly succeeded; the DEFERRABLE "+
			"FK did not fire at commit", profile.CanonicalUoM)
	}

	units, err := database.GetCompanyUnits(ctx)
	if err != nil {
		t.Fatalf("get company units: %v", err)
	}
	found := false
	for _, unit := range units {
		if unit.Value == profile.CanonicalUoM {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("canonical unit %q vanished from the list despite the refused delete",
			profile.CanonicalUoM)
	}
}

func TestCanonicalUnitMovesWithTheListInOneTransaction(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_canonical_together")
	ctx := testOrgCtx(t, database)

	if _, err := database.UpdateCompanyUnits(ctx, []CompanyUnit{
		{Value: "Pc", Label: "piece"},
		{Value: "EA", Label: "each"},
	}, "Pc"); err != nil {
		t.Fatalf("move the canonical unit with the list: %v", err)
	}

	units, err := database.GetCompanyUnits(ctx)
	if err != nil {
		t.Fatalf("get company units: %v", err)
	}
	if len(units) != 2 || units[0].Value != "Pc" || units[1].Value != "EA" {
		t.Errorf("units = %+v; want the new list in the new order", units)
	}
	profile, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile: %v", err)
	}
	if profile.CanonicalUoM != "Pc" {
		t.Errorf("canonical unit = %q; want the %q the save named", profile.CanonicalUoM, "Pc")
	}

	if _, err := database.UpdateCompanyUnits(ctx, []CompanyUnit{
		{Value: "Lot", Label: "Lot"},
		{Value: "EA", Label: "EA"},
	}, "m2"); err == nil || !strings.Contains(err.Error(),
		`company canonical unit "m2" is not on the company's unit list`) {
		t.Errorf("off-list canonical: err = %v; want a refusal naming the unit", err)
	}
	units, err = database.GetCompanyUnits(ctx)
	if err != nil {
		t.Fatalf("get company units after refusal: %v", err)
	}
	if len(units) != 2 || units[0].Value != "Pc" {
		t.Errorf("units = %+v; want the refused save to write nothing", units)
	}
	profile, err = database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile after refusal: %v", err)
	}
	if profile.CanonicalUoM != "Pc" {
		t.Errorf("canonical unit = %q after a refused save; want it kept \"Pc\"", profile.CanonicalUoM)
	}

	if _, err := database.UpdateCompanyUnits(ctx, []CompanyUnit{
		{Value: "EA", Label: "each"},
		{Value: "Pc", Label: "piece"},
	}, ""); err != nil {
		t.Fatalf("reorder the list without touching the canonical: %v", err)
	}
	profile, err = database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile after reorder: %v", err)
	}
	if profile.CanonicalUoM != "Pc" {
		t.Errorf("canonical unit = %q; want an empty canonical to keep the stored \"Pc\"", profile.CanonicalUoM)
	}
}

func TestRemovedUnitRevisionStillReadsBack(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_units_removed_revision")
	ctx := testOrgCtx(t, database)
	resetTestSequences(t, database)

	draft := leadTimeDraft("", 0, 0, 0, 0)
	draft.Items[0].UoM = "Pc"
	saved, err := database.SaveRevision(ctx, draft)
	if err != nil {
		t.Fatalf("save revision with UoM Pc: %v", err)
	}

	if _, err := database.UpdateCompanyUnits(ctx, []CompanyUnit{
		{Value: "Lot", Label: "Lot"},
		{Value: "EA", Label: "EA"},
		{Value: "m2", Label: "m²"},
	}, ""); err != nil {
		t.Fatalf("replace list without Pc: %v", err)
	}

	record, err := database.GetQuotation(ctx, saved.ID, nil)
	if err != nil {
		t.Fatalf("get quotation after list shrink: %v", err)
	}
	if len(record.Items) == 0 {
		t.Fatal("quotation read back with no items")
	}
	if got := record.Items[0].UoM; got != "Pc" {
		t.Errorf("stored item UoM read back as %q; want the snapshot value \"Pc\" "+
			"even though Pc left the company list", got)
	}
}
