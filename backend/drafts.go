package backend

import (
	"encoding/json"
	"fmt"

	"vera-app/backend/apicontract"
)

type DraftSummaryDTO struct {
	DisplayName  string
	Label        string
	Subject      string
	CustomerName string
	UpdatedAt    string
	ID           int64
	ItemCount    int
}

type DraftListPage struct {
	Drafts     []DraftSummaryDTO
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

type DraftDTO struct {
	Payload      string
	Subject      string
	CustomerName string
	UpdatedAt    string
	Label        string
	Currency     string
	ID           int64
	ItemCount    int
	CustomerID   int64
}

type SavedDraft struct {
	Payload      string
	Subject      string
	CustomerName string
	Label        string
	ID           int64
	ItemCount    int
	CustomerID   int64
}

func (q *Quotation) ListDrafts() ([]DraftSummaryDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return nil, err
	}
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Drafts []apicontract.DraftSummaryRow `json:"drafts"`
	}
	if err := client.Get("/v1/drafts", &response); err != nil {
		return nil, err
	}
	result := make([]DraftSummaryDTO, 0, len(response.Drafts))
	for _, row := range response.Drafts {
		result = append(result, draftSummaryDTO(row))
	}
	return result, nil
}

func draftSummaryDTO(row apicontract.DraftSummaryRow) DraftSummaryDTO {
	return DraftSummaryDTO{
		ID:           row.ID,
		Label:        row.Label,
		Subject:      row.Subject,
		CustomerName: row.CustomerName,
		ItemCount:    row.ItemCount,
		UpdatedAt:    row.UpdatedAt,
		DisplayName:  row.DisplayName,
	}
}

func (q *Quotation) ListDraftsPage(query ListPageQuery) (DraftListPage, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return DraftListPage{}, err
	}
	client, err := api()
	if err != nil {
		return DraftListPage{}, err
	}
	var response apicontract.DraftListPageResponse
	if err := client.Get("/v1/drafts?"+pagedListParams(query).Encode(), &response); err != nil {
		return DraftListPage{}, err
	}
	result := make([]DraftSummaryDTO, 0, len(response.Drafts))
	for _, row := range response.Drafts {
		result = append(result, draftSummaryDTO(row))
	}
	return DraftListPage{
		Drafts:     result,
		Page:       response.Page,
		PageSize:   response.PageSize,
		Total:      response.Total,
		TotalPages: response.TotalPages,
	}, nil
}

func (q *Quotation) GetDraft(id int64) (DraftDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return DraftDTO{}, err
	}
	client, err := api()
	if err != nil {
		return DraftDTO{}, err
	}
	var row struct {
		apicontract.DraftRow
		Currency string `json:"currency"`
	}
	if err := client.Get("/v1/drafts/"+idParam(id), &row); err != nil {
		return DraftDTO{}, err
	}
	draft := DraftDTO{
		ID:           row.ID,
		Label:        row.Label,
		Subject:      row.Subject,
		CustomerName: row.CustomerName,
		ItemCount:    row.ItemCount,
		UpdatedAt:    row.UpdatedAt,
		Currency:     row.Currency,
	}
	if len(row.Payload) > 0 {
		draft.Payload = string(row.Payload)
	}
	if row.CustomerID != nil {
		draft.CustomerID = *row.CustomerID
	}
	return draft, nil
}

func (q *Quotation) SaveDraft(draft SavedDraft) (int64, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return 0, err
	}
	if draft.Payload == "" {
		return 0, fmt.Errorf("there is nothing to save yet")
	}
	if !json.Valid([]byte(draft.Payload)) {
		return 0, fmt.Errorf("the quotation state could not be saved: it is not valid data")
	}
	client, err := api()
	if err != nil {
		return 0, err
	}
	body := map[string]any{
		"label":        draft.Label,
		"subject":      draft.Subject,
		"customerName": draft.CustomerName,
		"itemCount":    draft.ItemCount,
		"payload":      json.RawMessage(draft.Payload),
	}
	if draft.CustomerID > 0 {
		body["customerId"] = draft.CustomerID
	}
	if draft.ID > 0 {
		body["id"] = draft.ID
	}
	var response struct {
		ID int64 `json:"id"`
	}
	if err := client.Post("/v1/drafts", body, &response); err != nil {
		return 0, err
	}
	return response.ID, nil
}

func (q *Quotation) DeleteDraft(id int64) error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	client, err := api()
	if err != nil {
		return err
	}
	return client.Delete("/v1/drafts/"+idParam(id), nil)
}

func idParam(id int64) string {
	return fmt.Sprintf("%d", id)
}
