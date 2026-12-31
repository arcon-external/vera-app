package gpdf

import "testing"

func TestItemBandingFollowsPositionNotNumber(t *testing.T) {
	e := testEngine(t)
	in := Input{Items: []Item{
		{No: 2, DescMain: "Line two", Qty: "1", UoM: "Lot", UnitPrice: "1.000", Total: "1.000"},
		{No: 4, DescMain: "Line four", Qty: "1", UoM: "Lot", UnitPrice: "2.000", Total: "2.000"},
	}}

	rows := e.measureRows(in, e.derive(in))
	if len(rows) != 2 {
		t.Fatalf("measured %d rows; want 2", len(rows))
	}
	if rows[0].stripe {
		t.Errorf("item at position 1 (No 2) is banded; the template leaves the first item unbanded")
	}
	if !rows[1].stripe {
		t.Errorf("item at position 2 (No 4) is not banded; the template bands the second item. " +
			"Two adjacent unbanded rows are what number-parity banding produces once a number is missing")
	}
}
