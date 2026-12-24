package apicontract

// Issue #725: the paged, searchable quotation archive and drafts list share
// one query vocabulary. A request naming none of these three parameters keeps
// the original unpaged response shape exactly; naming any of them asks for the
// paged shape with page, pageSize, total and totalPages beside the rows.

const (
	// ListPageParam is the 1-based page number.
	ListPageParam = "page"
	// ListPageSizeParam is the rows per page, 1..ListPageSizeMax.
	ListPageSizeParam = "page_size"
	// ListSearchParam is the whitespace-separated search term.
	ListSearchParam = "search"

	// ListPageSizeDefault is the page size when the caller omits one.
	ListPageSizeDefault = 25
	// ListPageSizeMax bounds a caller-supplied page size.
	ListPageSizeMax = 100
	// ListSearchMaxChars bounds the trimmed search, counted in characters.
	ListSearchMaxChars = 200
	// ListSearchMaxTokens bounds the whitespace-separated search tokens.
	ListSearchMaxTokens = 5

	// QuotationListInvalidCode is the stable refusal code for a malformed
	// paged quotation archive query.
	QuotationListInvalidCode = "quotation_list_invalid"
	// DraftListInvalidCode is the stable refusal code for a malformed paged
	// drafts query.
	DraftListInvalidCode = "draft_list_invalid"
)

// QuotationListPageResponse is one page of the quotation archive with the
// unpaged match count. The page may be empty past the last page while total
// still reports every matching quotation.
type QuotationListPageResponse struct {
	Quotations []QuotationSummaryRow `json:"quotations"`
	Page       int                   `json:"page"`
	PageSize   int                   `json:"pageSize"`
	Total      int                   `json:"total"`
	TotalPages int                   `json:"totalPages"`
}

// DraftListPageResponse is one page of the caller's own drafts with their
// total. total counts only the caller's matching drafts, never another
// account's.
type DraftListPageResponse struct {
	Drafts     []DraftSummaryRow `json:"drafts"`
	Page       int               `json:"page"`
	PageSize   int               `json:"pageSize"`
	Total      int               `json:"total"`
	TotalPages int               `json:"totalPages"`
}
