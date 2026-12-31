package backend

import (
	"net/url"
	"strconv"
	"strings"

	"vera-app/backend/apicontract"
	"vera-app/backend/poreport"
)

func (q *Quotation) GetPurchaseOrderFulfillment(
	query poreport.FulfillmentQuery,
) (poreport.FulfillmentPage, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return poreport.FulfillmentPage{}, err
	}
	client, err := api()
	if err != nil {
		return poreport.FulfillmentPage{}, err
	}
	params := url.Values{}
	if currency := strings.TrimSpace(query.Currency); currency != "" {
		params.Set("currency", currency)
	}
	if status := strings.TrimSpace(query.Status); status != "" &&
		status != string(poreport.FulfillmentStatusAll) {
		params.Set("status", status)
	}
	if search := strings.TrimSpace(query.Search); search != "" {
		params.Set("search", search)
	}
	if query.Page > 0 {
		params.Set("page", strconv.Itoa(query.Page))
	}
	if query.PageSize > 0 {
		params.Set(apicontract.PurchaseOrderFulfillmentPageSizeParam,
			strconv.Itoa(query.PageSize))
	}

	var page poreport.FulfillmentPage
	if err := client.Get(
		apicontract.PurchaseOrderFulfillmentPath+"?"+params.Encode(), &page); err != nil {
		return poreport.FulfillmentPage{}, err
	}
	return page, nil
}
