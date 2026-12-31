package backend

import (
	"encoding/json"
	"testing"

	"vera-app/backend/apicontract"
)

type oldPurchaseOrderRow struct {
	UUID            string `json:"uuid"`
	State           string `json:"state"`
	QuoteNumber     string `json:"quoteNumber"`
	CustomerName    string `json:"customerName"`
	PONumber        string `json:"poNumber"`
	ReceivedDate    string `json:"receivedDate"`
	Currency        string `json:"currency"`
	ID              int64  `json:"id"`
	QuotationID     int64  `json:"quotationId"`
	SourceRevision  int16  `json:"sourceRevision,omitempty"`
	CustomerID      int64  `json:"customerId"`
	SubtotalMinor   int64  `json:"subtotalMinor"`
	GrandTotalMinor int64  `json:"grandTotalMinor"`
	SourceMissing   bool   `json:"sourceMissing"`
}

func TestOldShapePayloadDecodesAndDerivesTheSourceState(t *testing.T) {
	liveJSON := `{"id":1,"uuid":"u1","state":"draft","quotationId":7,
		"customerId":2,"quoteNumber":"1502260001","sourceMissing":false}`
	var live apicontract.PurchaseOrderRow
	if err := json.Unmarshal([]byte(liveJSON), &live); err != nil {
		t.Fatalf("old live payload into the new row: %v", err)
	}
	liveDTO := mapPurchaseOrderDTO(live)
	if liveDTO.SourceState != "live" || liveDTO.SourceMissing || !liveDTO.PrintedTotalsKnown {
		t.Errorf("derived live state = %q missing %v printedKnown %v; want live/false/true",
			liveDTO.SourceState, liveDTO.SourceMissing, liveDTO.PrintedTotalsKnown)
	}
	if liveDTO.SourceRevision != 0 {
		t.Errorf("revision = %d; revision 00 must survive as a real linked revision", liveDTO.SourceRevision)
	}

	formerJSON := `{"id":2,"uuid":"u2","state":"draft","quotationId":9,
		"customerId":2,"quoteNumber":"1502260002","sourceMissing":true}`
	var former apicontract.PurchaseOrderRow
	if err := json.Unmarshal([]byte(formerJSON), &former); err != nil {
		t.Fatalf("old former payload into the new row: %v", err)
	}
	formerDTO := mapPurchaseOrderDTO(former)
	if formerDTO.SourceState != "former" || !formerDTO.SourceMissing || !formerDTO.PrintedTotalsKnown {
		t.Errorf("derived former state = %q missing %v printedKnown %v; want former/true/true",
			formerDTO.SourceState, formerDTO.SourceMissing, formerDTO.PrintedTotalsKnown)
	}
}

func TestNewNeverLinkedPayloadStillDecodesIntoAnOldRow(t *testing.T) {
	newJSON := `{"id":3,"uuid":"u3","state":"draft","quotationId":0,
		"customerId":0,"sourceRevision":0,"quoteNumber":"","customerName":"",
		"sourceMissing":true,"sourceState":"never","printedTotalsKnown":false,
		"subtotalMinor":0,"grandTotalMinor":0}`
	var old oldPurchaseOrderRow
	if err := json.Unmarshal([]byte(newJSON), &old); err != nil {
		t.Fatalf("new never-linked payload into an old row: %v", err)
	}
	if !old.SourceMissing || old.QuotationID != 0 || old.CustomerID != 0 || old.SourceRevision != 0 {
		t.Errorf("old reader saw = %+v; want numeric zeros and the Source-missing flag", old)
	}
}

func TestPurchaseOrderDTOKeepsConfirmationRequest(t *testing.T) {
	row := apicontract.PurchaseOrderRow{ID: 11, UUID: "u11", State: "draft",
		ConfirmationRequested: true}
	dto := mapPurchaseOrderDTO(row)
	if !dto.ConfirmationRequested {
		t.Errorf("confirmation_requested lost in the desktop DTO: %+v", dto)
	}
}

func TestPurchaseOrderDTOKeepsSplitLineFields(t *testing.T) {
	row := apicontract.PurchaseOrderRow{
		ID: 10, UUID: "u10", State: "draft",
		Items: []apicontract.PurchaseOrderItemRow{{
			LineNumber:        1,
			Description:       "Mounting and cable termination",
			GroupKey:          "g:panel",
			ParentDescription: "Mounting package",
			DescriptionLines:  []string{"Cable tray", "Terminations"},
		}},
	}
	dto := mapPurchaseOrderDTO(row)
	if len(dto.Items) != 1 {
		t.Fatalf("items = %d; want 1", len(dto.Items))
	}
	item := dto.Items[0]
	if item.GroupKey != "g:panel" ||
		item.ParentDescription != "Mounting package" ||
		len(item.DescriptionLines) != 2 ||
		item.DescriptionLines[0] != "Cable tray" {
		t.Errorf("split-line fields lost in the desktop DTO: %+v", item)
	}
}
