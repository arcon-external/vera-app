package backend

import (
	"strconv"

	"vera-app/backend/apicontract"
)

func (q *Quotation) CloseQuotation(id int64, reason string) (ArchivedQuotation, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return ArchivedQuotation{}, err
	}
	client, err := api()
	if err != nil {
		return ArchivedQuotation{}, err
	}
	var detail apicontract.QuotationDetail
	if err := client.Post(
		"/v1/quotations/"+strconv.FormatInt(id, 10)+"/close",
		apicontract.QuotationCloseRequest{Reason: reason},
		&detail,
	); err != nil {
		return ArchivedQuotation{}, err
	}
	return archivedQuotation(detail), nil
}

func (q *Quotation) ReopenQuotation(id int64) (ArchivedQuotation, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return ArchivedQuotation{}, err
	}
	client, err := api()
	if err != nil {
		return ArchivedQuotation{}, err
	}
	var detail apicontract.QuotationDetail
	if err := client.Post(
		"/v1/quotations/"+strconv.FormatInt(id, 10)+"/reopen",
		nil,
		&detail,
	); err != nil {
		return ArchivedQuotation{}, err
	}
	return archivedQuotation(detail), nil
}
