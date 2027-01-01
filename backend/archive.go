package backend

import (
	"net/url"
	"strconv"
	"strings"

	"vera-app/backend/apicontract"
	"vera-app/backend/currency"
)

type ArchivedQuotationSummary struct {
	QuoteNumber    string
	CustomerName   string
	Subject        string
	Currency       string
	CreatedAt      string
	DisplayGrand   string
	ID             int64
	GrandTotal     int64
	RevisionNumber int16
	Closed         bool
}

type ArchivedQuotationItem struct {
	DisplayMarginAmount      string
	Description              string
	DisplayMarginalizedTotal string
	UoM                      string
	DisplayMarginalizedUnit  string
	DisplayUnitPrice         string
	DisplayOriginalTotal     string
	Subs                     []ArchivedQuotationSubItem
	MarginAmount             int64
	DiscountAmount           int64
	ListUnitPrice            int64
	ItemNo                   int
	OriginalTotal            int64
	MarginalizedUnitPrice    int64
	UnitPrice                int64
	MarginalizedTotal        int64
	Qty                      int64
	MarginPercent            int16
	DiscountPercent          int16
	MarginEnabled            bool
	DiscountEnabled          bool
	ShowSubPrices            bool
}

type ArchivedQuotationSubItem struct {
	DisplayMarginAmount      string
	Description              string
	Details                  []string
	DisplayMarginalizedTotal string
	UoM                      string
	DisplayMarginalizedUnit  string
	DisplayOriginalUnit      string
	DisplayOriginalTotal     string
	MarginAmount             int64
	DiscountAmount           int64
	ListUnitPrice            int64
	SubNo                    int
	OriginalUnitPrice        int64
	OriginalTotal            int64
	MarginalizedUnitPrice    int64
	MarginalizedTotal        int64
	Qty                      int64
	MarginPercent            int16
	DiscountPercent          int16
	MarginEnabled            bool
	DiscountEnabled          bool
}

type ArchivedQuotation struct {
	DisplayPpn                  string
	DisplayOriginalGrand        string
	DisplayOriginalDiscount     string
	RecipientName               string
	RecipientAddress            string
	Incoterm                    string
	HTMLSnapshot                string
	Note                        string
	DisplayNett                 string
	DisplayProfit               string
	DisplayMarginalizedAfterTax string
	TaxZone                     string
	TaxCategory                 string
	TaxType                     string
	ServiceCategory             string
	DisplayTax                  string
	DisplayMarginalizedGrand    string
	DisplayMarginalizedDiscount string
	DisplayMarginalizedSubtotal string
	DisplayOriginalSubtotal     string
	CustomerAddress             string
	Items                       []ArchivedQuotationItem
	AvailableRevisions          []int16
	ArchivedQuotationSummary
	OriginalGrand                       int64
	OriginalSubtotal                    int64
	MarginalizedAfterTax                int64
	PpnAmount                           int64
	NettProfit                          int64
	MarginalizedSubtotal                int64
	MarginalizedDiscount                int64
	ProfitAmount                        int64
	OriginalDiscount                    int64
	TaxAmount                           int64
	MarginalizedGrand                   int64
	CustomerGrandTotal                  int64
	CustomerCode                        int16
	DisplayLeadTime                     string
	LeadTimeYears                       uint8
	LeadTimeMonths                      uint8
	LeadTimeWeeks                       uint8
	LeadTimeDays                        uint8
	PaymentTermDays                     int16
	DiscountPercent                     int16
	ValidityDays                        int16
	TaxRateBps                          int16
	ClosedAt                            *string
	ClosedByName                        string
	ClosedReason                        string
	ValidUntil                          *string
	ExpiredUnclosed                     bool
	IssuedAt                            string
	CanCorrectSameRevision              bool
	SameRevisionCorrectionBlockedReason string
}

type ListPageQuery struct {
	Page     int
	PageSize int
	Search   string
}

type QuotationListPage struct {
	Quotations []ArchivedQuotationSummary
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

func pagedListParams(query ListPageQuery) url.Values {
	page := query.Page
	if page < 1 {
		page = 1
	}
	pageSize := query.PageSize
	if pageSize == 0 {
		pageSize = apicontract.ListPageSizeDefault
	}
	params := url.Values{}
	params.Set(apicontract.ListPageParam, strconv.Itoa(page))
	params.Set(apicontract.ListPageSizeParam, strconv.Itoa(pageSize))
	if search := strings.TrimSpace(query.Search); search != "" {
		params.Set(apicontract.ListSearchParam, search)
	}
	return params
}

func archivedQuotationSummary(row apicontract.QuotationSummaryRow) ArchivedQuotationSummary {
	return ArchivedQuotationSummary{
		ID:             row.ID,
		QuoteNumber:    row.QuoteNumber,
		RevisionNumber: row.RevisionNumber,
		CustomerName:   row.CustomerName,
		Subject:        row.Subject,
		Currency:       row.Currency,
		CreatedAt:      row.CreatedAt,
		GrandTotal:     row.GrandTotal,
		DisplayGrand:   row.DisplayGrand,
		Closed:         row.Closed,
	}
}

func (q *Quotation) ListQuotations() ([]ArchivedQuotationSummary, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return nil, err
	}
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Quotations []apicontract.QuotationSummaryRow `json:"quotations"`
	}
	if err := client.Get("/v1/quotations", &response); err != nil {
		return nil, err
	}
	result := make([]ArchivedQuotationSummary, 0, len(response.Quotations))
	for _, row := range response.Quotations {
		result = append(result, archivedQuotationSummary(row))
	}
	return result, nil
}

func (q *Quotation) ListQuotationsPage(query ListPageQuery) (QuotationListPage, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return QuotationListPage{}, err
	}
	client, err := api()
	if err != nil {
		return QuotationListPage{}, err
	}
	var response apicontract.QuotationListPageResponse
	if err := client.Get("/v1/quotations?"+pagedListParams(query).Encode(), &response); err != nil {
		return QuotationListPage{}, err
	}
	result := make([]ArchivedQuotationSummary, 0, len(response.Quotations))
	for _, row := range response.Quotations {
		result = append(result, archivedQuotationSummary(row))
	}
	return QuotationListPage{
		Quotations: result,
		Page:       response.Page,
		PageSize:   response.PageSize,
		Total:      response.Total,
		TotalPages: response.TotalPages,
	}, nil
}

func (q *Quotation) GetQuotation(id int64) (ArchivedQuotation, error) {
	return q.fetchQuotation("/v1/quotations/" + strconv.FormatInt(id, 10))
}

func (q *Quotation) GetQuotationRevision(id int64, revision int16) (ArchivedQuotation, error) {
	return q.fetchQuotation("/v1/quotations/" + strconv.FormatInt(id, 10) +
		"?revision=" + strconv.Itoa(int(revision)))
}

func (q *Quotation) fetchQuotation(path string) (ArchivedQuotation, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return ArchivedQuotation{}, err
	}
	client, err := api()
	if err != nil {
		return ArchivedQuotation{}, err
	}
	var detail apicontract.QuotationDetail
	if err := client.Get(path, &detail); err != nil {
		return ArchivedQuotation{}, err
	}
	return archivedQuotation(detail), nil
}

func archivedQuotation(detail apicontract.QuotationDetail) ArchivedQuotation {
	items := make([]ArchivedQuotationItem, 0, len(detail.Items))
	for _, item := range detail.Items {
		subs := make([]ArchivedQuotationSubItem, 0, len(item.Subs))
		for _, sub := range item.Subs {
			subs = append(subs, ArchivedQuotationSubItem{
				SubNo:                    sub.SubNo,
				Description:              sub.Description,
				Details:                  append(make([]string, 0, len(sub.Details)), sub.Details...),
				Qty:                      sub.Qty,
				UoM:                      sub.UoM,
				OriginalUnitPrice:        sub.OriginalUnitPrice,
				MarginEnabled:            sub.MarginEnabled,
				MarginPercent:            sub.MarginPercent,
				DiscountEnabled:          sub.DiscountEnabled,
				DiscountPercent:          sub.DiscountPercent,
				ListUnitPrice:            sub.ListUnitPrice,
				DiscountAmount:           sub.DiscountAmount,
				MarginAmount:             sub.MarginAmount,
				OriginalTotal:            sub.OriginalTotal,
				MarginalizedUnitPrice:    sub.MarginalizedUnitPrice,
				MarginalizedTotal:        sub.MarginalizedTotal,
				DisplayOriginalUnit:      sub.DisplayOriginalUnit,
				DisplayOriginalTotal:     sub.DisplayOriginalTotal,
				DisplayMarginalizedUnit:  sub.DisplayMarginalizedUnit,
				DisplayMarginalizedTotal: sub.DisplayMarginalizedTotal,
				DisplayMarginAmount:      sub.DisplayMarginAmount,
			})
		}
		items = append(items, ArchivedQuotationItem{
			ShowSubPrices:            item.ShowSubPrices,
			Subs:                     subs,
			ItemNo:                   item.ItemNo,
			Description:              item.Description,
			Qty:                      item.Qty,
			UoM:                      item.UoM,
			UnitPrice:                item.OriginalUnitPrice,
			DisplayUnitPrice:         item.DisplayOriginalUnit,
			MarginEnabled:            item.MarginEnabled,
			MarginPercent:            item.MarginPercent,
			DiscountEnabled:          item.DiscountEnabled,
			DiscountPercent:          item.DiscountPercent,
			ListUnitPrice:            item.ListUnitPrice,
			DiscountAmount:           item.DiscountAmount,
			MarginAmount:             item.MarginAmount,
			DisplayMarginAmount:      item.DisplayMarginAmount,
			OriginalTotal:            item.OriginalTotal,
			DisplayOriginalTotal:     item.DisplayOriginalTotal,
			MarginalizedUnitPrice:    item.MarginalizedUnitPrice,
			DisplayMarginalizedUnit:  item.DisplayMarginalizedUnit,
			MarginalizedTotal:        item.MarginalizedTotal,
			DisplayMarginalizedTotal: item.DisplayMarginalizedTotal,
		})
	}
	return ArchivedQuotation{
		ArchivedQuotationSummary: ArchivedQuotationSummary{
			ID:             detail.ID,
			QuoteNumber:    detail.QuoteNumber,
			RevisionNumber: detail.Revision,
			CustomerName:   detail.CustomerName,
			Subject:        detail.Subject,
			Currency:       currency.Normalize(detail.Currency),
			CreatedAt:      "",
			GrandTotal:     detail.GrandTotal,
			DisplayGrand:   detail.DisplayMarginalizedGrand,
			Closed:         detail.Closed,
		},
		RecipientName:               detail.RecipientName,
		RecipientAddress:            detail.RecipientAddress,
		Note:                        detail.Note,
		CustomerCode:                detail.CustomerCode,
		CustomerAddress:             detail.CustomerAddress,
		ValidityDays:                detail.ValidityDays,
		PaymentTermDays:             detail.PaymentTermDays,
		Incoterm:                    detail.Incoterm,
		DiscountPercent:             int16(detail.DiscountPercent),
		DisplayLeadTime:             detail.DisplayLeadTime,
		LeadTimeYears:               detail.LeadTimeYears,
		LeadTimeMonths:              detail.LeadTimeMonths,
		LeadTimeWeeks:               detail.LeadTimeWeeks,
		LeadTimeDays:                detail.LeadTimeDays,
		TaxZone:                     detail.TaxZone,
		TaxCategory:                 detail.TaxCategory,
		TaxType:                     detail.TaxType,
		ServiceCategory:             detail.ServiceCategory,
		PpnAmount:                   detail.PpnAmount,
		CustomerGrandTotal:          detail.GrandTotal,
		DisplayPpn:                  detail.DisplayPpn,
		OriginalSubtotal:            detail.OriginalSubtotal,
		OriginalDiscount:            detail.OriginalDiscount,
		OriginalGrand:               detail.OriginalGrand,
		MarginalizedSubtotal:        detail.MarginalizedSubtotal,
		MarginalizedDiscount:        detail.MarginalizedDiscount,
		MarginalizedGrand:           detail.MarginalizedGrand,
		TaxAmount:                   detail.TaxAmount,
		MarginalizedAfterTax:        detail.MarginalizedGrandAfterTax,
		ProfitAmount:                detail.ProfitAmount,
		NettProfit:                  detail.NettProfit,
		DisplayOriginalSubtotal:     detail.DisplayOriginalSubtotal,
		DisplayOriginalDiscount:     detail.DisplayOriginalDiscount,
		DisplayOriginalGrand:        detail.DisplayOriginalGrand,
		DisplayMarginalizedSubtotal: detail.DisplayMarginalizedSubtotal,
		DisplayMarginalizedDiscount: detail.DisplayMarginalizedDiscount,
		DisplayMarginalizedGrand:    detail.DisplayMarginalizedGrand,
		DisplayTax:                  detail.DisplayTax,
		DisplayMarginalizedAfterTax: detail.DisplayMarginalizedAfterTax,
		DisplayProfit:               detail.DisplayProfit,
		DisplayNett:                 detail.DisplayNett,
		Items:                       items,
		HTMLSnapshot:                detail.HTMLSnapshot,
		AvailableRevisions: append(make([]int16, 0, len(detail.AvailableRevisions)),
			detail.AvailableRevisions...),
		ClosedAt:                            detail.ClosedAt,
		ClosedByName:                        detail.ClosedByName,
		ClosedReason:                        detail.ClosedReason,
		ValidUntil:                          detail.ValidUntil,
		ExpiredUnclosed:                     detail.ExpiredUnclosed,
		IssuedAt:                            detail.IssuedAt,
		CanCorrectSameRevision:              detail.CanCorrectSameRevision,
		SameRevisionCorrectionBlockedReason: detail.SameRevisionCorrectionBlockedReason,
	}
}
