package backend

import (
	"net/url"
	"strconv"

	"vera-app/backend/apicontract"
)

type POSourceQuery struct {
	Search      string
	Page        int
	HideUsed    bool
	Queue       string
	ExcludePOID int64
}

type POSourceActivePODTO struct {
	ID    int64
	State string
}

type POSourceQuotationDTO struct {
	ActivePO             *POSourceActivePODTO
	QuoteNumber          string
	Subject              string
	CustomerName         string
	ID                   int64
	LatestRevision       int16
	IssuedRevisionCount  int
	AllBought            bool
	LeafCount            int
	RemainingLeafCount   int
	SavedPOCount         int
	DraftPOCount         int
	LegacyHeaderDiscount bool
	Closed               bool
	ClosedAt             *string
	ClosedReason         string
	ValidUntil           *string
	ExpiredUnclosed      bool
}

type POSourcePageDTO struct {
	Quotations []POSourceQuotationDTO
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

type POSourceRevisionDTO struct {
	IssuedAt string
	Revision int16
}

type POSourceRevisionsDTO struct {
	QuoteNumber  string
	Subject      string
	CustomerName string
	Revisions    []POSourceRevisionDTO
	QuotationID  int64
}

type POSourceSelection struct {
	QuotationID    int64
	RevisionNumber int16
}

type POSourceOccupancyDTO struct {
	ActivePO             *POSourceActivePODTO
	QuotationID          int64
	AllBought            bool
	RemainingLeafCount   int
	SavedPOCount         int
	DraftPOCount         int
	LegacyHeaderDiscount bool
	Closed               bool
	ClosedAt             *string
	ClosedReason         string
	ClosedByName         string
	ValidUntil           *string
	ExpiredUnclosed      bool
}

type POSourceAvailabilityItemDTO struct {
	QuotationItemNo          int
	QuotationSubNo           *int
	Label                    string
	Description              string
	ParentDescription        string
	GroupKey                 string
	DescriptionLines         []string
	UoM                      string
	QuotedQuantityScaled     int64
	BoughtQuantityScaled     int64
	DraftQuantityScaled      int64
	RemainingQuantityScaled  int64
	OverBoughtQuantityScaled int64
	QuotedUnitPriceMinor     int64
}

type POSourceAvailabilityDTO struct {
	QuotationID          int64
	RevisionNumber       int16
	LatestRevision       int16
	AllBought            bool
	LegacyHeaderDiscount bool
	SavedPOCount         int
	DraftPOCount         int
	Closed               bool
	ClosedAt             *string
	ClosedReason         string
	ValidUntil           *string
	ExpiredUnclosed      bool
	Items                []POSourceAvailabilityItemDTO
}

type POSourceValidationDTO struct {
	Reason         string
	QuotationID    int64
	RevisionNumber int16
	Valid          bool
}

func (q *Quotation) ListPOSourceQuotations(query POSourceQuery) (POSourcePageDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return POSourcePageDTO{}, err
	}
	client, err := api()
	if err != nil {
		return POSourcePageDTO{}, err
	}
	page := query.Page
	if page < 1 {
		page = 1
	}
	params := url.Values{}
	params.Set("page", strconv.Itoa(page))
	if query.Search != "" {
		params.Set("search", query.Search)
	}
	if query.HideUsed {
		params.Set("hideUsed", "true")
	}
	if query.Queue != "" {
		params.Set("queue", query.Queue)
	}
	if query.ExcludePOID > 0 {
		params.Set("excludePOId", strconv.FormatInt(query.ExcludePOID, 10))
	}
	var response apicontract.POSourceListResponse
	if err := client.Get("/v1/po-sources?"+params.Encode(), &response); err != nil {
		return POSourcePageDTO{}, err
	}
	rows := make([]POSourceQuotationDTO, 0, len(response.Quotations))
	for _, row := range response.Quotations {
		dto := POSourceQuotationDTO{
			ID:                   row.ID,
			QuoteNumber:          row.QuoteNumber,
			Subject:              row.Subject,
			CustomerName:         row.CustomerName,
			LatestRevision:       row.LatestRevision,
			IssuedRevisionCount:  row.IssuedRevisionCount,
			AllBought:            row.AllBought,
			LeafCount:            row.LeafCount,
			RemainingLeafCount:   row.RemainingLeafCount,
			SavedPOCount:         row.SavedPOCount,
			DraftPOCount:         row.DraftPOCount,
			LegacyHeaderDiscount: row.LegacyHeaderDiscount,
			Closed:               row.Closed,
			ClosedAt:             row.ClosedAt,
			ClosedReason:         row.ClosedReason,
			ValidUntil:           row.ValidUntil,
			ExpiredUnclosed:      row.ExpiredUnclosed,
		}
		if row.ActivePO != nil {
			dto.ActivePO = &POSourceActivePODTO{
				ID:    row.ActivePO.ID,
				State: row.ActivePO.State,
			}
		}
		rows = append(rows, dto)
	}
	return POSourcePageDTO{
		Quotations: rows,
		Page:       response.Page,
		PageSize:   response.PageSize,
		Total:      response.Total,
		TotalPages: response.TotalPages,
	}, nil
}

func (q *Quotation) ListPOSourceRevisions(quotationID int64) (POSourceRevisionsDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return POSourceRevisionsDTO{}, err
	}
	client, err := api()
	if err != nil {
		return POSourceRevisionsDTO{}, err
	}
	var response apicontract.POSourceRevisionsResponse
	path := "/v1/po-sources/" + strconv.FormatInt(quotationID, 10) + "/revisions"
	if err := client.Get(path, &response); err != nil {
		return POSourceRevisionsDTO{}, err
	}
	revisions := make([]POSourceRevisionDTO, 0, len(response.Revisions))
	for _, revision := range response.Revisions {
		revisions = append(revisions, POSourceRevisionDTO{
			Revision: revision.Revision,
			IssuedAt: revision.IssuedAt,
		})
	}
	return POSourceRevisionsDTO{
		QuotationID:  response.QuotationID,
		QuoteNumber:  response.QuoteNumber,
		Subject:      response.Subject,
		CustomerName: response.CustomerName,
		Revisions:    revisions,
	}, nil
}

func (q *Quotation) ValidatePOSource(selection POSourceSelection) (POSourceValidationDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return POSourceValidationDTO{}, err
	}
	client, err := api()
	if err != nil {
		return POSourceValidationDTO{}, err
	}
	revisionNumber := selection.RevisionNumber
	var response apicontract.POSourceValidationResponse
	if err := client.Post("/v1/po-sources/validate", apicontract.POSourceValidateRequest{
		QuotationID:    selection.QuotationID,
		RevisionNumber: &revisionNumber,
	}, &response); err != nil {
		return POSourceValidationDTO{}, err
	}
	return POSourceValidationDTO{
		Valid:          response.Valid,
		Reason:         response.Reason,
		QuotationID:    response.QuotationID,
		RevisionNumber: response.RevisionNumber,
	}, nil
}

func (q *Quotation) GetPOSourceOccupancy(quotationID int64) (POSourceOccupancyDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return POSourceOccupancyDTO{}, err
	}
	client, err := api()
	if err != nil {
		return POSourceOccupancyDTO{}, err
	}
	var response apicontract.POSourceOccupancyResponse
	path := "/v1/po-sources/" + strconv.FormatInt(quotationID, 10) + "/occupancy"
	if err := client.Get(path, &response); err != nil {
		return POSourceOccupancyDTO{}, err
	}
	dto := POSourceOccupancyDTO{
		QuotationID:          response.QuotationID,
		AllBought:            response.AllBought,
		RemainingLeafCount:   response.RemainingLeafCount,
		SavedPOCount:         response.SavedPOCount,
		DraftPOCount:         response.DraftPOCount,
		LegacyHeaderDiscount: response.LegacyHeaderDiscount,
		Closed:               response.Closed,
		ClosedAt:             response.ClosedAt,
		ClosedReason:         response.ClosedReason,
		ClosedByName:         response.ClosedByName,
		ValidUntil:           response.ValidUntil,
		ExpiredUnclosed:      response.ExpiredUnclosed,
	}
	if response.ActivePO != nil {
		dto.ActivePO = &POSourceActivePODTO{
			ID:    response.ActivePO.ID,
			State: response.ActivePO.State,
		}
	}
	return dto, nil
}

func (q *Quotation) GetQuotationAvailability(quotationID int64, revision int16) (POSourceAvailabilityDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return POSourceAvailabilityDTO{}, err
	}
	client, err := api()
	if err != nil {
		return POSourceAvailabilityDTO{}, err
	}
	var response apicontract.POSourceAvailabilityResponse
	path := "/v1/po-sources/" + strconv.FormatInt(quotationID, 10) + "/availability"
	if revision >= 0 {
		path += "?revision=" + strconv.Itoa(int(revision))
	}
	if err := client.Get(path, &response); err != nil {
		return POSourceAvailabilityDTO{}, err
	}
	items := make([]POSourceAvailabilityItemDTO, 0, len(response.Items))
	for _, item := range response.Items {
		items = append(items, POSourceAvailabilityItemDTO{
			QuotationItemNo:          item.QuotationItemNo,
			QuotationSubNo:           item.QuotationSubNo,
			Label:                    item.Label,
			Description:              item.Description,
			ParentDescription:        item.ParentDescription,
			GroupKey:                 item.GroupKey,
			DescriptionLines:         item.DescriptionLines,
			UoM:                      item.UoM,
			QuotedQuantityScaled:     item.QuotedQuantityScaled,
			BoughtQuantityScaled:     item.BoughtQuantityScaled,
			DraftQuantityScaled:      item.DraftQuantityScaled,
			RemainingQuantityScaled:  item.RemainingQuantityScaled,
			OverBoughtQuantityScaled: item.OverBoughtQuantityScaled,
			QuotedUnitPriceMinor:     item.QuotedUnitPriceMinor,
		})
	}
	return POSourceAvailabilityDTO{
		QuotationID:          response.QuotationID,
		RevisionNumber:       response.RevisionNumber,
		LatestRevision:       response.LatestRevision,
		AllBought:            response.AllBought,
		LegacyHeaderDiscount: response.LegacyHeaderDiscount,
		SavedPOCount:         response.SavedPOCount,
		DraftPOCount:         response.DraftPOCount,
		Closed:               response.Closed,
		ClosedAt:             response.ClosedAt,
		ClosedReason:         response.ClosedReason,
		ValidUntil:           response.ValidUntil,
		ExpiredUnclosed:      response.ExpiredUnclosed,
		Items:                items,
	}, nil
}
