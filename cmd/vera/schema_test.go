package main

import (
	"strings"
	"testing"

	"vera-app/backend"
)

func TestSchemaNamesTheServiceCategoriesTheServerAccepts(t *testing.T) {
	var out, errOut strings.Builder
	if code := Run([]string{"schema"}, &out, &errOut); code != exitOK {
		t.Fatalf("vera schema exited %d: %s", code, errOut.String())
	}
	reference := out.String()

	for _, category := range []string{
		backend.ServiceCategoryNonConstruction,
		backend.ServiceCategoryConstruction,
	} {
		if !strings.Contains(reference, category) {
			t.Errorf("`vera schema` never mentions %q, which is a category the "+
				"server accepts. Anyone quoting services is left guessing.", category)
		}
	}
}

func TestSchemaDoesNotOfferTheRetiredCategories(t *testing.T) {
	var out, errOut strings.Builder
	if code := Run([]string{"schema"}, &out, &errOut); code != exitOK {
		t.Fatalf("vera schema exited %d: %s", code, errOut.String())
	}
	reference := out.String()

	for _, retired := range []string{
		backend.TaxCategorySupplyOnly,
		backend.TaxCategorySupplyInstall,
		backend.TaxCategorySupplyInstallConstruction,
	} {
		if strings.Contains(reference, retired) {
			t.Errorf("`vera schema` offers %q as a serviceCategory value. It is the "+
				"retired taxCategory vocabulary, read through a different field, and "+
				"the server rejects it here.", retired)
		}
	}
}
