package backend

import (
	"net/url"
	"strconv"
	"strings"

	"vera-app/backend/apicontract"
)

type PurchaseOrderListQuery struct {
	Search        string
	State         string
	CustomerIDs   []int64
	ReceivedFrom  string
	ReceivedTo    string
	SourceMissing string
	Category      string
	Page          int
	PageSize      int
}

type PurchaseOrderListRowDTO struct {
	UUID             string
	State            string
	PONumber         string
	QuoteNumber      string
	CustomerName     string
	ReceivedDate     string
	Currency         string
	ID               int64
	CustomerID       int64
	SourceRevision   int16
	SourceMissing    bool
	SourceState      string
	BusinessCategory string
}

type PurchaseOrderListCustomerDTO struct {
	Name string
	ID   int64
}

type PurchaseOrderListPageDTO struct {
	PurchaseOrders []PurchaseOrderListRowDTO
	Customers      []PurchaseOrderListCustomerDTO
	Page           int
	PageSize       int
	Total          int
	TotalPages     int
}

func (q *Quotation) ListPurchaseOrders(query PurchaseOrderListQuery) (PurchaseOrderListPageDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderListPageDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderListPageDTO{}, err
	}
	page := query.Page
	if page < 1 {
		page = 1
	}
	params := url.Values{}
	params.Set("page", strconv.Itoa(page))
	if query.PageSize != 0 {
		params.Set(apicontract.PurchaseOrderListPageSizeParam, strconv.Itoa(query.PageSize))
	}
	if strings.TrimSpace(query.Search) != "" {
		params.Set("search", query.Search)
	}
	if state := strings.TrimSpace(query.State); state != "" {
		params.Set("state", state)
	}
	if from := strings.TrimSpace(query.ReceivedFrom); from != "" {
		params.Set("receivedFrom", from)
	}
	if to := strings.TrimSpace(query.ReceivedTo); to != "" {
		params.Set("receivedTo", to)
	}
	if mode := strings.TrimSpace(query.SourceMissing); mode != "" && mode != "any" {
		params.Set("sourceMissing", mode)
	}
	if category := strings.TrimSpace(query.Category); category != "" {
		params.Set("category", category)
	}
	for _, id := range query.CustomerIDs {
		params.Add("customerId", strconv.FormatInt(id, 10))
	}

	var response apicontract.PurchaseOrderListResponse
	if err := client.Get("/v1/purchase-orders?"+params.Encode(), &response); err != nil {
		return PurchaseOrderListPageDTO{}, err
	}

	rows := make([]PurchaseOrderListRowDTO, 0, len(response.PurchaseOrders))
	for _, row := range response.PurchaseOrders {
		rows = append(rows, PurchaseOrderListRowDTO{
			ID:               row.ID,
			UUID:             row.UUID,
			State:            row.State,
			PONumber:         row.PONumber,
			QuoteNumber:      row.QuoteNumber,
			SourceRevision:   row.SourceRevision,
			CustomerID:       row.CustomerID,
			CustomerName:     row.CustomerName,
			ReceivedDate:     row.ReceivedDate,
			Currency:         row.Currency,
			BusinessCategory: row.BusinessCategory,
			SourceMissing:    row.SourceMissing,
			SourceState:      row.SourceState,
		})
	}
	customers := make([]PurchaseOrderListCustomerDTO, 0, len(response.Customers))
	for _, customer := range response.Customers {
		customers = append(customers, PurchaseOrderListCustomerDTO{
			ID:   customer.ID,
			Name: customer.Name,
		})
	}
	return PurchaseOrderListPageDTO{
		PurchaseOrders: rows,
		Customers:      customers,
		Page:           response.Page,
		PageSize:       response.PageSize,
		Total:          response.Total,
		TotalPages:     response.TotalPages,
	}, nil
}
