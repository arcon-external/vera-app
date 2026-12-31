package apicontract

const (
	ListPageParam     = "page"
	ListPageSizeParam = "page_size"
	ListSearchParam   = "search"

	ListPageSizeDefault = 25
	ListPageSizeMax     = 100
	ListSearchMaxChars  = 200
	ListSearchMaxTokens = 5

	QuotationListInvalidCode = "quotation_list_invalid"
	DraftListInvalidCode     = "draft_list_invalid"
)

type QuotationListPageResponse struct {
	Quotations []QuotationSummaryRow `json:"quotations"`
	Page       int                   `json:"page"`
	PageSize   int                   `json:"pageSize"`
	Total      int                   `json:"total"`
	TotalPages int                   `json:"totalPages"`
}

type DraftListPageResponse struct {
	Drafts     []DraftSummaryRow `json:"drafts"`
	Page       int               `json:"page"`
	PageSize   int               `json:"pageSize"`
	Total      int               `json:"total"`
	TotalPages int               `json:"totalPages"`
}
