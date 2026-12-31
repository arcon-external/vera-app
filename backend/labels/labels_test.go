package labels

import (
	"strings"
	"testing"
)

var wantDefaults = map[LabelKey]string{
	LabelDocTitle:          "QUOTATION",
	LabelRecipientHeading:  "Quotation to",
	LabelTermsHeading:      "Terms and Conditions",
	LabelMetaQuotationNo:   "Quotation No.",
	LabelMetaIssueDate:     "Issue Date",
	LabelMetaValidUntil:    "Valid Until",
	LabelMetaRevision:      "Revision",
	LabelSubject:           "Subject",
	LabelNote:              "Note",
	LabelColumnNo:          "No.",
	LabelColumnDescription: "Description",
	LabelColumnQty:         "Qty.",
	LabelColumnUoM:         "UoM",
	LabelColumnUnitPrice:   "Unit Price",
	LabelColumnAfterDisc:   "After Disc.",
	LabelColumnTotal:       "Total",
	LabelTotalSubTotal:     "Sub Total",
	LabelTotalDiscount:     "Discount",
	LabelTotalPpn:          "PPN 11%",
	LabelTotalGrandTotal:   "Grand Total",
	LabelClosing: "We will be happy to supply information that you may need and trust " +
		"that you call on us to fill your order, which will receive our prompt " +
		"and careful attention.",
	LabelVerifyScan:    "Scan to verify this quotation",
	LabelVerifyCode:    "or enter code",
	LabelTermsPayment:  "1. Payment terms agreed for this quotation is {payment} days.",
	LabelTermsValidity: "2. This quotation is valid for {validity} days.",
	LabelTermsLeadTime: "3. Lead time is {leadtime}.",
	LabelTermsIncoterm: "4. Incoterms: {incoterm}",
}

func TestDefaultLabelsEqualWhatTheTemplatePrinted(t *testing.T) {
	d := DefaultLabels()

	if got := len(LabelDefaults()); got != len(wantDefaults) {
		t.Errorf("the label set declares %d keys; this pin expects %d. "+
			"A key was added or removed without updating the pin.", got, len(wantDefaults))
	}

	for _, def := range LabelDefaults() {
		want, ok := wantDefaults[def.Key]
		if !ok {
			t.Errorf("label %q has no pinned default; every key must be pinned "+
				"against what the template printed before #339", def.Key)
			continue
		}
		if got := d.Get(def.Key); got != want {
			t.Errorf("default for %q = %q; want %q (what the template printed)", def.Key, got, want)
		}
		if len(def.Default) > def.MaxLen {
			t.Errorf("label %q default is %d characters but the cap is %d",
				def.Key, len(def.Default), def.MaxLen)
		}
	}

	for key := range wantDefaults {
		if !Known(key) {
			t.Errorf("the pin carries %q, which the label set no longer declares", key)
		}
	}
}

func TestDefaultLabelsFillEveryField(t *testing.T) {
	d := DefaultLabels()
	for _, def := range LabelDefaults() {
		if d.Get(def.Key) == "" {
			t.Errorf("DefaultLabels().%s is empty; every field must carry its default", def.Key)
		}
	}
	if got := len(LabelDefaults()); got != 27 {
		t.Errorf("the editable set is %d keys (23 labels + 4 terms sentences); want 27", got)
	}
}

func TestNoteLabelDefault(t *testing.T) {
	def, ok := Declaration(LabelNote)
	if !ok {
		t.Fatal("LabelNote is not declared; the note card's heading would print blank")
	}
	if def.Default != "Note" {
		t.Errorf("note label default = %q; want %q", def.Default, "Note")
	}
	if def.MaxLen < 20 || def.MaxLen > 60 {
		t.Errorf("note label cap = %d; a heading needs a sensible cap between 20 and 60", def.MaxLen)
	}
	if got := DefaultLabels().Note; got != "Note" {
		t.Errorf("DefaultLabels().Note = %q; want %q", got, "Note")
	}
}

func TestTermsSubstituteToTheOldSentences(t *testing.T) {
	got := DefaultLabels().Terms(TermsValues{
		PaymentTerm: 90,
		Validity:    30,
		LeadTime:    "60 Days",
		Incoterm:    "FOB",
	})
	want := []string{
		"1. Payment terms agreed for this quotation is 90 days.",
		"2. This quotation is valid for 30 days.",
		"3. Lead time is 60 Days.",
		"4. Incoterms: FOB",
	}
	if len(got) != len(want) {
		t.Fatalf("substituted %d terms; want %d", len(got), len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("term %d = %q; want %q", i+1, got[i], want[i])
		}
	}
}

func TestTermsSubstitutionIsSinglePass(t *testing.T) {
	d := DefaultLabels()
	d.TermsLeadTime = "3. Lead time is {leadtime} ({incoterm})."
	got := d.Terms(TermsValues{PaymentTerm: 1, Validity: 1, LeadTime: "{incoterm}", Incoterm: "FOB"})
	if got[2] != "3. Lead time is {incoterm} (FOB)." {
		t.Errorf("term 3 = %q; want the injected token left literal", got[2])
	}
}

func TestResolveOverridesFallsBackToDefaults(t *testing.T) {
	base := DefaultLabels()

	if got := ResolveOverrides(nil); got != base {
		t.Errorf("no overrides resolved to %+v; want the defaults", got)
	}
	if got := ResolveOverrides(map[string]string{"docTitle": "   "}); got != base {
		t.Errorf("a blank override changed the document: %+v", got)
	}
	if got := ResolveOverrides(map[string]string{"retiredLabel": "x"}); got != base {
		t.Errorf("an unknown key changed the document: %+v", got)
	}

	overrides := map[string]string{"docTitle": "PROPOSAL", "closing": "Thank you."}
	want := base
	want.DocTitle = "PROPOSAL"
	want.Closing = "Thank you."
	if got := ResolveOverrides(overrides); got != want {
		t.Errorf("overrides resolved to %+v; want %+v", got, want)
	}
}

func TestWithDefaultsFillsEveryBlankField(t *testing.T) {
	partial := DocumentLabels{DocTitle: "ESTIMATE", Subject: "   "}
	got := partial.WithDefaults()
	if got.DocTitle != "ESTIMATE" {
		t.Errorf("WithDefaults overwrote a set field: docTitle = %q", got.DocTitle)
	}
	if got.Subject != "Subject" {
		t.Errorf("WithDefaults left a whitespace-only field as %q; a blank label would print", got.Subject)
	}
	if got.Closing != DefaultLabels().Closing {
		t.Error("WithDefaults left an empty field empty; a blank label would print")
	}
}

func TestGetSetRoundTripEveryKey(t *testing.T) {
	var d DocumentLabels
	for _, def := range LabelDefaults() {
		if !d.Set(def.Key, "v-"+string(def.Key)) {
			t.Errorf("Set(%q) refused a known key", def.Key)
			continue
		}
		if got := d.Get(def.Key); got != "v-"+string(def.Key) {
			t.Errorf("Get(%q) = %q after Set; the two switches disagree", def.Key, got)
		}
	}
	if d.Set(LabelKey("nope"), "x") {
		t.Error("Set accepted an unknown key; a caller could invent a field by naming one")
	}
	if d.Get(LabelKey("nope")) != "" {
		t.Error("Get returned a value for an unknown key")
	}
}

func TestValidateOverrideAcceptsTheDefaults(t *testing.T) {
	for _, def := range LabelDefaults() {
		if err := ValidateOverride(def, def.Default); err != nil {
			t.Errorf("ValidateOverride(%q, default) = %v; the default must be storable", def.Key, err)
		}
	}
}

func TestValidateOverrideRefusesBadInput(t *testing.T) {
	short, _ := Declaration(LabelSubject)
	terms, _ := Declaration(LabelTermsPayment)

	cases := []struct {
		name string
		def  LabelDefault
		text string
		want string
	}{
		{"a tag", short, "Sub<b>ject</b>", "subject"},
		{"a lone angle bracket", short, "Subject >", "subject"},
		{"a template action", short, "Subject {{.Margin}}", "subject"},
		{"a newline", short, "Subject\nline", "subject"},
		{"a tab", short, "Sub\tject", "subject"},
		{"a delete character", short, "Sub\x7fject", "subject"},
		{"over the cap", short, strings.Repeat("x", short.MaxLen+1), "subject"},
		{"an unknown token", terms, "1. Payment is {amount} days.", "termsPayment"},
		{"an unclosed token", terms, "1. Payment is {payment days.", "termsPayment"},
		{"a stray brace", terms, "1. Payment is {payment} days }", "termsPayment"},
		{"a stray closing brace", terms, "1. Payment is } {payment} days.", "termsPayment"},
		{"a nested brace", terms, "1. Payment is {pay{ment}} days.", "termsPayment"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateOverride(tc.def, tc.text)
			if err == nil {
				t.Fatalf("ValidateOverride(%q) accepted %q", tc.def.Key, tc.text)
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Errorf("error %q does not name the field %q", err, tc.want)
			}
		})
	}
}

func TestValidateOverrideAcceptsEveryToken(t *testing.T) {
	terms, _ := Declaration(LabelTermsPayment)
	for _, text := range []string{
		"Payment is agreed.",
		"{payment} days",
		"{payment} {validity} {leadtime} {incoterm}",
		"Payment {payment}, validity {validity}, lead {leadtime}, term {incoterm}",
	} {
		if err := ValidateOverride(terms, text); err != nil {
			t.Errorf("ValidateOverride refused %q: %v", text, err)
		}
	}
}

func TestCheckOverrides(t *testing.T) {
	if err := CheckOverrides(nil); err != nil {
		t.Errorf("CheckOverrides(nil) = %v; an empty set is a full clear to defaults", err)
	}
	if err := CheckOverrides([]CompanyLabel{{Key: "docTitle", Value: "PROPOSAL"}}); err != nil {
		t.Errorf("CheckOverrides refused a plain override: %v", err)
	}
	if err := CheckOverrides([]CompanyLabel{{Key: "notALabel", Value: "x"}}); err == nil {
		t.Error("CheckOverrides accepted an unknown key")
	} else if !strings.Contains(err.Error(), "notALabel") {
		t.Errorf("error %q does not name the key", err)
	}
	if err := CheckOverrides([]CompanyLabel{
		{Key: "docTitle", Value: "A"}, {Key: " docTitle ", Value: "B"},
	}); err == nil {
		t.Error("CheckOverrides accepted the same key twice")
	} else if !strings.Contains(err.Error(), "docTitle") {
		t.Errorf("error %q does not name the duplicated key", err)
	}
	if err := CheckOverrides([]CompanyLabel{{Key: "docTitle", Value: "<script>"}}); err == nil {
		t.Error("CheckOverrides accepted markup")
	}
}
