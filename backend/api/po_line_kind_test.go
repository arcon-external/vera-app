package api

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
)

func TestPurchaseOrderLineKindRoundTripsOverTheAPI(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_line_kind")
	quotationID, _ := exportForSelector(t, server, token, quotationInput())
	draft := decodePurchaseOrder(t, mustCreatePODraft(t, server, token, quotationID))
	path := "/v1/purchase-orders/" + strconv.FormatInt(draft.ID, 10)

	if len(draft.Items) != 2 {
		t.Fatalf("items = %d; want the two source lines", len(draft.Items))
	}
	for index, item := range draft.Items {
		if item.LineKind != "quotation" {
			t.Errorf("source line %d kind = %q; want quotation", index+1, item.LineKind)
		}
	}

	body := draftUpdateBody(draft)
	items, _ := body["items"].([]map[string]any)
	items = append(items, map[string]any{
		"description":    "Freight surcharge",
		"quantityScaled": 20000,
		"uom":            "Lot",
		"unitPriceMinor": 500000,
		"lineKind":       "extra",
	})
	body["items"] = items
	code, response := doJSON(t, server, http.MethodPut, path, token, body)
	if code != http.StatusOK {
		t.Fatalf("save with an extra = %d (%v)", code, response)
	}
	updated := decodePurchaseOrder(t, response)
	if len(updated.Items) != 3 {
		t.Fatalf("saved items = %d; want 3", len(updated.Items))
	}
	if updated.Items[0].LineKind != "quotation" || updated.Items[1].LineKind != "quotation" {
		t.Errorf("absent-kind lines read %q / %q; want quotation",
			updated.Items[0].LineKind, updated.Items[1].LineKind)
	}
	extra := updated.Items[2]
	if extra.LineKind != "extra" || extra.QuotationItemNo != nil || extra.QuotationSubNo != nil {
		t.Errorf("extra line = %+v; want kind extra with no reference", extra)
	}
	if extra.Description != "Freight surcharge" || extra.QuantityScaled != 20000 ||
		extra.UoM != "Lot" || extra.UnitPriceMinor != 500000 {
		t.Errorf("extra values = %+v; want the editable entry", extra)
	}

	code, response = doJSON(t, server, http.MethodGet, path, token, nil)
	if code != http.StatusOK {
		t.Fatalf("reopen = %d (%v)", code, response)
	}
	reopened := decodePurchaseOrder(t, response)
	if len(reopened.Items) != 3 || reopened.Items[2].LineKind != "extra" {
		t.Errorf("reopened lines = %+v; want the extra preserved", reopened.Items)
	}

	finalBody := finalizeBody(reopened, "PO-655-KIND")
	finalItems, _ := finalBody["items"].([]map[string]any)
	for index := range finalItems {
		if index < len(reopened.Items) {
			finalItems[index]["lineKind"] = reopened.Items[index].LineKind
		}
	}
	finalBody["items"] = finalItems
	finalBody["acknowledgedExtra"] = []int{3}
	code, response = doJSON(t, server, http.MethodPost, path+"/finalize", token, finalBody)
	if code != http.StatusOK {
		t.Fatalf("finalize with an extra = %d (%v)", code, response)
	}
	saved := decodePurchaseOrder(t, response)
	if saved.State != "saved" || len(saved.Items) != 3 || saved.Items[2].LineKind != "extra" {
		t.Errorf("saved record = %+v; want the extra still extra", saved)
	}

	correctBody := correctionBody(saved, "Restate the freight line")
	correctItems, _ := correctBody["items"].([]map[string]any)
	for index := range correctItems {
		if index < len(saved.Items) {
			correctItems[index]["lineKind"] = saved.Items[index].LineKind
		}
	}
	correctBody["items"] = correctItems
	code, response = doJSON(t, server, http.MethodPost, path+"/correction", token, correctBody)
	if code != http.StatusOK {
		t.Fatalf("correction = %d (%v)", code, response)
	}
	code, response = doJSON(t, server, http.MethodGet, path+"/history", token, nil)
	if code != http.StatusOK {
		t.Fatalf("history = %d (%v)", code, response)
	}
	var history struct {
		History []struct {
			Items []struct {
				LineNumber int    `json:"lineNumber"`
				LineKind   string `json:"lineKind"`
			} `json:"items"`
		} `json:"history"`
	}
	encodeDecode(t, response, &history)
	if len(history.History) != 1 || len(history.History[0].Items) != 3 {
		t.Fatalf("history = %+v; want one three-line snapshot", history.History)
	}
	wantKinds := []string{"quotation", "quotation", "extra"}
	for index, item := range history.History[0].Items {
		if item.LineKind != wantKinds[index] {
			t.Errorf("snapshot line %d kind = %q; want %q",
				item.LineNumber, item.LineKind, wantKinds[index])
		}
	}
}

func TestPurchaseOrderLineKindRefusalsAreNamed(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_line_kind_refusals")
	quotationID, _ := exportForSelector(t, server, token, quotationInput())
	draft := decodePurchaseOrder(t, mustCreatePODraft(t, server, token, quotationID))
	path := "/v1/purchase-orders/" + strconv.FormatInt(draft.ID, 10)

	cases := []struct {
		name  string
		patch map[string]any
	}{
		{name: "unknown kind", patch: map[string]any{"lineKind": "pass_through"}},
		{
			name:  "extra names a quotation reference",
			patch: map[string]any{"lineKind": "extra"},
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			code, snapshot := doJSON(t, server, http.MethodGet, path, token, nil)
			if code != http.StatusOK {
				t.Fatalf("reload = %d (%v)", code, snapshot)
			}
			current := decodePurchaseOrder(t, snapshot)
			body := draftUpdateBody(current)
			items, _ := body["items"].([]map[string]any)
			for key, value := range testCase.patch {
				items[0][key] = value
			}
			if testCase.name == "extra names a quotation reference" {
				items[0]["quotationItemNo"] = 1
				items[0]["quotationSubNo"] = nil
			}
			body["items"] = items
			code, response := doJSON(t, server, http.MethodPut, path, token, body)
			if code != http.StatusUnprocessableEntity {
				t.Fatalf("save = %d (%v); want 422", code, response)
			}
			if response["code"] != "po_line_kind_invalid" {
				t.Errorf("code = %v; want po_line_kind_invalid", response["code"])
			}
			if message, _ := response["error"].(string); message == "" {
				t.Errorf("a refusal must carry its message: %v", response)
			}
		})
	}
}

func TestPurchaseOrderAggregateAcceptsAnExtraChildOverTheAPI(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_line_kind_aggregate")
	quotationID, _ := exportForSelector(t, server, token, quotationInput())
	draft := decodePurchaseOrder(t, mustCreatePODraft(t, server, token, quotationID))
	path := "/v1/purchase-orders/" + strconv.FormatInt(draft.ID, 10)

	body := draftUpdateBody(draft)
	items, _ := body["items"].([]map[string]any)
	items[0]["aggregateGroupIndex"] = 1
	items = append([]map[string]any{items[0], {
		"description":         "Freight surcharge",
		"quantityScaled":      20000,
		"uom":                 "Lot",
		"unitPriceMinor":      500000,
		"lineKind":            "extra",
		"aggregateGroupIndex": 1,
	}}, items[1])
	body["items"] = items
	body["aggregateGroups"] = []map[string]any{
		aggregateGroupPayload("Delivered package", 10000, "Lot", true),
	}
	code, response := doJSON(t, server, http.MethodPut, path, token, body)
	if code != http.StatusOK {
		t.Fatalf("save grouped extra = %d (%v)", code, response)
	}
	saved := decodePurchaseOrder(t, response)
	if len(saved.AggregateGroups) != 1 {
		t.Fatalf("groups = %d; want 1", len(saved.AggregateGroups))
	}
	group := saved.AggregateGroups[0]
	if group.TotalMinor != 1216000 || !group.ShowChildrenToCustomer {
		t.Errorf("group = %+v; want total 1216000 with children shown", group)
	}
	if len(saved.Items) != 3 || saved.Items[1].LineKind != "extra" {
		t.Fatalf("saved lines = %+v; want the extra as the second line", saved.Items)
	}
	if saved.Items[0].AggregateGroupID == nil || *saved.Items[0].AggregateGroupID != group.ID {
		t.Errorf("quotation child membership = %v; want group %d",
			saved.Items[0].AggregateGroupID, group.ID)
	}
	if saved.Items[1].AggregateGroupID == nil || *saved.Items[1].AggregateGroupID != group.ID {
		t.Errorf("extra child membership = %v; want group %d",
			saved.Items[1].AggregateGroupID, group.ID)
	}
	if saved.Items[2].AggregateGroupID != nil {
		t.Errorf("ungrouped line membership = %v; want none", saved.Items[2].AggregateGroupID)
	}
	if saved.SubtotalMinor != saved.Items[0].NetMinor+saved.Items[1].NetMinor+saved.Items[2].NetMinor {
		t.Errorf("subtotal %d does not equal the sum of its lines (%+v)",
			saved.SubtotalMinor, saved.Items)
	}

	forbidden := []string{"cost", "margin", "variance", "pph", "supplier"}
	assertNoInternalEconomics := func(what string, encoded map[string]any) {
		t.Helper()
		for key := range encoded {
			lower := strings.ToLower(key)
			for _, word := range forbidden {
				if strings.Contains(lower, word) {
					t.Errorf("%s carries %q (%q)", what, key, word)
				}
			}
		}
	}
	rawItems, _ := response["items"].([]any)
	if len(rawItems) != 3 {
		t.Fatalf("raw items = %d; want 3", len(rawItems))
	}
	extraJSON, _ := rawItems[1].(map[string]any)
	assertNoInternalEconomics("the extra line", extraJSON)
	rawGroups, _ := response["aggregateGroups"].([]any)
	groupJSON, _ := rawGroups[0].(map[string]any)
	assertNoInternalEconomics("the aggregate header", groupJSON)
}
