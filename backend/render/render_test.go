package render

import "testing"

func TestActiveRendererIsUsable(t *testing.T) {
	if Active == nil {
		t.Fatal("no renderer was selected; the engine files' build tags do not " +
			"cover this configuration, so an export would panic")
	}
	if Active.Name() == "" {
		t.Error("the active renderer has no name, so nothing can report which engine a build carries")
	}
}
