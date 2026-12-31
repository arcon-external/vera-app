package poreport

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

type FulfillmentStatus string

const (
	FulfillmentStatusOpen            FulfillmentStatus = "open"
	FulfillmentStatusExpiredUnclosed FulfillmentStatus = "expired_unclosed"
	FulfillmentStatusAllBought       FulfillmentStatus = "all_bought"
	FulfillmentStatusClosed          FulfillmentStatus = "closed"
	FulfillmentStatusAll             FulfillmentStatus = "all"
)

const (
	FulfillmentDefaultPageSize = 25
	FulfillmentMaxPageSize     = 100
	FulfillmentSearchMaxChars  = 200
	FulfillmentSearchMaxTokens = 5
)

func IsFulfillmentStatus(value FulfillmentStatus) bool {
	switch value {
	case FulfillmentStatusOpen, FulfillmentStatusExpiredUnclosed,
		FulfillmentStatusAllBought, FulfillmentStatusClosed:
		return true
	default:
		return false
	}
}

type FulfillmentQuery struct {
	Currency string `json:"currency"`
	Status   string `json:"status"`
	Search   string `json:"search"`
	Page     int    `json:"page"`
	PageSize int    `json:"pageSize"`
}

type FulfillmentContribution struct {
	ID                      int64  `json:"id"`
	PONumber                string `json:"poNumber"`
	State                   string `json:"state"`
	ReceivedDate            string `json:"receivedDate"`
	AllocatedQuantityScaled int64  `json:"allocatedQuantityScaled"`
}

type FulfillmentItem struct {
	QuotationItemNo int    `json:"quotationItemNo"`
	QuotationSubNo  *int   `json:"quotationSubNo"`
	Label           string `json:"label"`
	Description     string `json:"description"`
	GroupTitle      string `json:"groupTitle,omitempty"`
	Removed         bool   `json:"removed,omitempty"`

	QuotedQuantityScaled          int64 `json:"quotedQuantityScaled"`
	BoughtQuantityScaled          int64 `json:"boughtQuantityScaled"`
	UnsoldQuantityScaled          int64 `json:"unsoldQuantityScaled"`
	ExpiredUnboughtQuantityScaled int64 `json:"expiredUnboughtQuantityScaled"`
	OverBoughtQuantityScaled      int64 `json:"overBoughtQuantityScaled"`

	RealizedAmountMinor        int64 `json:"realizedAmountMinor"`
	RealizedMarginMinor        int64 `json:"realizedMarginMinor"`
	UnsoldAmountMinor          int64 `json:"unsoldAmountMinor"`
	UnsoldMarginMinor          int64 `json:"unsoldMarginMinor"`
	ExpiredUnboughtAmountMinor int64 `json:"expiredUnboughtAmountMinor"`
	ExpiredUnboughtMarginMinor int64 `json:"expiredUnboughtMarginMinor"`

	QuantityExtraIncomeAmountMinor int64 `json:"quantityExtraIncomeAmountMinor"`
	QuantityExtraIncomeMarginMinor int64 `json:"quantityExtraIncomeMarginMinor"`
	PriceExtraIncomeMinor          int64 `json:"priceExtraIncomeMinor"`
	PriceLossMinor                 int64 `json:"priceLossMinor"`
	ClosedLossAmountMinor          int64 `json:"closedLossAmountMinor"`
	ClosedLossMarginMinor          int64 `json:"closedLossMarginMinor"`

	PurchaseOrders []FulfillmentContribution `json:"purchaseOrders"`
}

type FulfillmentExtraExpense struct {
	PurchaseOrderID int64  `json:"purchaseOrderId"`
	PONumber        string `json:"poNumber"`
	LineNumber      int    `json:"lineNumber"`
	Description     string `json:"description"`
	QuantityScaled  int64  `json:"quantityScaled"`
	UoM             string `json:"uom"`
	AmountMinor     int64  `json:"amountMinor"`
	GroupTitle      string `json:"groupTitle,omitempty"`
}

type FulfillmentQuotation struct {
	QuotationID    int64                     `json:"quotationId"`
	QuoteNumber    string                    `json:"quoteNumber"`
	CustomerName   string                    `json:"customerName"`
	Subject        string                    `json:"subject"`
	Currency       string                    `json:"currency"`
	LatestRevision int16                     `json:"latestRevision"`
	IssuedAt       string                    `json:"issuedAt"`
	ValidUntil     string                    `json:"validUntil"`
	Status         string                    `json:"status"`
	Items          []FulfillmentItem         `json:"items"`
	ExtraExpenses  []FulfillmentExtraExpense `json:"extraExpenses"`
}

type FulfillmentPage struct {
	AsOf       string                 `json:"asOf"`
	Filter     FulfillmentQuery       `json:"filter"`
	Quotations []FulfillmentQuotation `json:"quotations"`
	Page       int                    `json:"page"`
	PageSize   int                    `json:"pageSize"`
	Total      int                    `json:"total"`
	TotalPages int                    `json:"totalPages"`
}

func FulfillmentSearchTokens(value string) ([]string, error) {
	fields := strings.Fields(strings.ToLower(value))
	if len(fields) > FulfillmentSearchMaxTokens {
		return nil, fmt.Errorf(
			"%w: search has %d tokens; at most %d are allowed",
			ErrInvalid, len(fields), FulfillmentSearchMaxTokens)
	}
	if len(fields) == 0 {
		return nil, nil
	}
	normalized := strings.Join(fields, " ")
	if utf8.RuneCountInString(normalized) > FulfillmentSearchMaxChars {
		runes := []rune(normalized)
		normalized = string(runes[:FulfillmentSearchMaxChars])
	}
	return strings.Fields(normalized), nil
}

func NormalizeFulfillmentQuery(query FulfillmentQuery) (FulfillmentQuery, error) {
	query.Currency = strings.TrimSpace(query.Currency)
	if query.Currency == "" {
		return FulfillmentQuery{}, fmt.Errorf("%w: currency is required", ErrInvalid)
	}

	query.Status = strings.TrimSpace(query.Status)
	if query.Status == "" {
		query.Status = string(FulfillmentStatusAll)
	}
	status := FulfillmentStatus(query.Status)
	if status != FulfillmentStatusAll && !IsFulfillmentStatus(status) {
		return FulfillmentQuery{}, fmt.Errorf(
			"%w: status %q must be all, open, expired_unclosed, all_bought or closed",
			ErrInvalid, query.Status)
	}

	searchTokens, err := FulfillmentSearchTokens(query.Search)
	if err != nil {
		return FulfillmentQuery{}, err
	}
	query.Search = strings.Join(searchTokens, " ")

	if query.Page < 1 {
		query.Page = 1
	}
	switch {
	case query.PageSize == 0:
		query.PageSize = FulfillmentDefaultPageSize
	case query.PageSize < 0 || query.PageSize > FulfillmentMaxPageSize:
		return FulfillmentQuery{}, fmt.Errorf(
			"%w: page size %d is outside 1..%d",
			ErrInvalid, query.PageSize, FulfillmentMaxPageSize)
	}
	return query, nil
}
