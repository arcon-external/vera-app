package gpdf

import (
	"testing"

	"vera-app/backend/render/quotation"
)

func TestEngineInputCarriesTheNote(t *testing.T) {
	const note = "Delivery is ex-works.\nInstallation by the customer."
	in := engineInput(quotation.Input{Note: note})
	if in.Note != note {
		t.Errorf("engine note = %q; want %q", in.Note, note)
	}
	if got := engineInput(quotation.Input{}).Note; got != "" {
		t.Errorf("engine note = %q for a quotation with no note; want empty", got)
	}
}
