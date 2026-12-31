package apicontract

const PurchaseOrderListPageSizeParam = "page_size"

type PurchaseOrderListRow struct {
	UUID             string `json:"uuid"`
	State            string `json:"state"`
	PONumber         string `json:"poNumber"`
	QuoteNumber      string `json:"quoteNumber"`
	CustomerName     string `json:"customerName"`
	ReceivedDate     string `json:"receivedDate"`
	Currency         string `json:"currency"`
	BusinessCategory string `json:"businessCategory"`
	ID               int64  `json:"id"`
	CustomerID       int64  `json:"customerId"`
	SourceRevision   int16  `json:"sourceRevision"`
	SourceMissing    bool   `json:"sourceMissing"`
	SourceState      string `json:"sourceState"`
}

type PurchaseOrderCustomerRow struct {
	Name string `json:"name"`
	ID   int64  `json:"id"`
}

type PurchaseOrderListResponse struct {
	PurchaseOrders []PurchaseOrderListRow     `json:"purchaseOrders"`
	Customers      []PurchaseOrderCustomerRow `json:"customers"`
	Page           int                        `json:"page"`
	PageSize       int                        `json:"pageSize"`
	Total          int                        `json:"total"`
	TotalPages     int                        `json:"totalPages"`
}
