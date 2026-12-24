package backend

import (
	"net/url"

	"vera-app/backend/apicontract"
)

// Issue #741 phase 2: the desktop's read of the staff home month card. It
// calls the same session-only server endpoint the web portal uses; staff-safe
// aggregates only, with no admin report figure. The awaiting-for-PO count is
// deliberately absent: it comes from the po-sources awaiting queue's total.

// HomeSummaryDTO is the staff home month card. The JSON tags keep the Wails
// models on the contract's lower-camel field names, matching the frontend's
// HomeSummary exactly.
type HomeSummaryDTO struct {
	Month                  string `json:"month"`
	AsOf                   string `json:"asOf"`
	Currency               string `json:"currency"`
	QuotationsIssued       int    `json:"quotationsIssued"`
	QuotationsRevised      int    `json:"quotationsRevised"`
	QuotedAmountMinor      int64  `json:"quotedAmountMinor"`
	QuotationsPerDay       []int  `json:"quotationsPerDay"`
	PurchaseOrdersReceived int    `json:"purchaseOrdersReceived"`
}

// GetHomeSummary reads one month's staff home summary (YYYY-MM). An empty
// month sends no parameter so the server defaults to the current Jakarta
// month; a malformed month is the server's 400 invalid_month, surfaced as its
// typed StatusError.
func (q *Quotation) GetHomeSummary(month string) (HomeSummaryDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return HomeSummaryDTO{}, err
	}
	client, err := api()
	if err != nil {
		return HomeSummaryDTO{}, err
	}
	path := "/v1/home/summary"
	if month != "" {
		params := url.Values{}
		params.Set("month", month)
		path += "?" + params.Encode()
	}
	var response apicontract.HomeSummaryResponse
	if err := client.Get(path, &response); err != nil {
		return HomeSummaryDTO{}, err
	}
	return HomeSummaryDTO{
		Month:                  response.Month,
		AsOf:                   response.AsOf,
		Currency:               response.Currency,
		QuotationsIssued:       response.QuotationsIssued,
		QuotationsRevised:      response.QuotationsRevised,
		QuotedAmountMinor:      response.QuotedAmountMinor,
		QuotationsPerDay:       response.QuotationsPerDay,
		PurchaseOrdersReceived: response.PurchaseOrdersReceived,
	}, nil
}
