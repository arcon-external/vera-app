package backend

import (
	"net/url"
	"strings"

	"vera-app/backend/apicontract"
	"vera-app/backend/poreport"
)

func (q *Quotation) GetPurchaseOrderReport(query poreport.Query) (poreport.Report, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return poreport.Report{}, err
	}
	client, err := api()
	if err != nil {
		return poreport.Report{}, err
	}
	params := url.Values{}
	params.Set("from", strings.TrimSpace(query.From))
	params.Set("to", strings.TrimSpace(query.To))
	params.Set("bucket", strings.TrimSpace(query.Bucket))
	if category := strings.TrimSpace(query.Category); category != "" {
		params.Set("category", category)
	}
	if currency := strings.TrimSpace(query.Currency); currency != "" {
		params.Set("currency", currency)
	}

	var report poreport.Report
	if err := client.Get(apicontract.PurchaseOrderReportPath+"?"+params.Encode(), &report); err != nil {
		return poreport.Report{}, err
	}
	return report, nil
}
