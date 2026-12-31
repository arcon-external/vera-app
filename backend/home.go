package backend

import (
	"net/url"

	"vera-app/backend/apicontract"
)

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
