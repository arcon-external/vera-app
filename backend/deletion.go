package backend

import (
	"encoding/json"

	"vera-app/backend/apiclient"
	"vera-app/backend/apicontract"
)

type DeletionRecordDTO struct {
	Type             string
	UUID             string
	DocumentNumber   string
	SourceReference  string
	Label            string
	State            string
	Revisions        []int16
	ID               int64
	Version          int64
	DocumentVersions int
	HistoryEntries   int
}

type DeletionScopeDTO struct {
	Scope             string
	UnavailableReason string
	Removes           []DeletionRecordDTO
	Preserves         []DeletionRecordDTO
	Available         bool
	RequiresChallenge bool
}

type DeletionPreviewDTO struct {
	TargetType          string
	TargetUUID          string
	DocumentNumber      string
	DocumentNumberLabel string
	QuoteNumber         string
	PONumber            string
	CustomerName        string
	State               string
	Fingerprint         string
	Scopes              []DeletionScopeDTO
	TargetID            int64
	Version             int64
	SourceMissing       bool
}

type DeletionPreviewInput struct {
	TargetType string
	TargetID   int64
}

type DeletionChallengeInput struct {
	TargetType          string
	TargetID            int64
	Scope               string
	ExpectedFingerprint string
}

type DeletionChallengeResult struct {
	Challenge *DeletionChallengeDTO
	Changed   *DeletionChangedDTO
}

type DeletionChallengeDTO struct {
	ChallengeID string
	Letters     string
	ExpiresAt   string
	Fingerprint string
}

type DeletionConfirmInput struct {
	TargetType          string
	TargetID            int64
	Scope               string
	Reason              string
	TypedNumber         string
	ExpectedFingerprint string
	ChallengeID         string
	ChallengeLetters    string
}

type DeletionChangeDTO struct {
	Field  string
	Label  string
	Before string
	After  string
}

type DeletionChangedDTO struct {
	Preview *DeletionPreviewDTO
	Changes []DeletionChangeDTO
}

type DeletionOutcomeDTO struct {
	Removed  []DeletionRecordDTO
	AuditIDs []int64
}

type DeletionConfirmResult struct {
	Outcome          *DeletionOutcomeDTO
	Changed          *DeletionChangedDTO
	ChallengeProblem string
}

func (q *Quotation) PreviewDeletion(input DeletionPreviewInput) (DeletionPreviewDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return DeletionPreviewDTO{}, err
	}
	client, err := api()
	if err != nil {
		return DeletionPreviewDTO{}, err
	}
	var response apicontract.DeletionPreviewResponse
	if err := client.Post("/v1/deletions/preview", apicontract.DeletionPreviewRequest{
		TargetType: input.TargetType,
		TargetID:   input.TargetID,
	}, &response); err != nil {
		return DeletionPreviewDTO{}, err
	}
	return mapDeletionPreviewDTO(response), nil
}

func (q *Quotation) CreateDeletionChallenge(input DeletionChallengeInput) (DeletionChallengeResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return DeletionChallengeResult{}, err
	}
	client, err := api()
	if err != nil {
		return DeletionChallengeResult{}, err
	}
	var response apicontract.DeletionChallengeResponse
	err = client.Post("/v1/deletions/challenge", apicontract.DeletionChallengeRequest{
		TargetType:          input.TargetType,
		TargetID:            input.TargetID,
		Scope:               input.Scope,
		ExpectedFingerprint: input.ExpectedFingerprint,
	}, &response)
	if err != nil {
		if conflict := apiclient.DeletionOf(err); conflict != nil {
			changed := deletionChangedFrom(conflict)
			return DeletionChallengeResult{Changed: changed}, nil
		}
		return DeletionChallengeResult{}, err
	}
	return DeletionChallengeResult{Challenge: &DeletionChallengeDTO{
		ChallengeID: response.ChallengeID,
		Letters:     response.Letters,
		ExpiresAt:   response.ExpiresAt,
		Fingerprint: response.Fingerprint,
	}}, nil
}

func deletionChangedFrom(conflict *apiclient.DeletionConflictInfo) *DeletionChangedDTO {
	changed := &DeletionChangedDTO{
		Changes: make([]DeletionChangeDTO, 0, len(conflict.Changes)),
	}
	for _, change := range conflict.Changes {
		changed.Changes = append(changed.Changes, DeletionChangeDTO{
			Field: change.Field, Label: change.Label,
			Before: change.Before, After: change.After,
		})
	}
	if len(conflict.Preview) > 0 {
		var preview apicontract.DeletionPreviewResponse
		if json.Unmarshal(conflict.Preview, &preview) == nil {
			mapped := mapDeletionPreviewDTO(preview)
			changed.Preview = &mapped
		}
	}
	return changed
}

func (q *Quotation) ConfirmDeletion(input DeletionConfirmInput) (DeletionConfirmResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return DeletionConfirmResult{}, err
	}
	client, err := api()
	if err != nil {
		return DeletionConfirmResult{}, err
	}
	var response apicontract.DeletionConfirmResponse
	err = client.Post("/v1/deletions", apicontract.DeletionConfirmRequest{
		TargetType:          input.TargetType,
		TargetID:            input.TargetID,
		Scope:               input.Scope,
		Reason:              input.Reason,
		TypedNumber:         input.TypedNumber,
		ExpectedFingerprint: input.ExpectedFingerprint,
		ChallengeID:         input.ChallengeID,
		ChallengeLetters:    input.ChallengeLetters,
	}, &response)
	if err != nil {
		if conflict := apiclient.DeletionOf(err); conflict != nil {
			return DeletionConfirmResult{Changed: deletionChangedFrom(conflict)}, nil
		}
		switch apiclient.CodeOf(err) {
		case "deletion_challenge_required":
			return DeletionConfirmResult{ChallengeProblem: "required"}, nil
		case "deletion_challenge_invalid":
			return DeletionConfirmResult{ChallengeProblem: "invalid"}, nil
		case "deletion_challenge_expired":
			return DeletionConfirmResult{ChallengeProblem: "expired"}, nil
		}
		return DeletionConfirmResult{}, err
	}
	outcome := &DeletionOutcomeDTO{
		Removed:  make([]DeletionRecordDTO, 0, len(response.Removed)),
		AuditIDs: response.AuditIDs,
	}
	for _, record := range response.Removed {
		outcome.Removed = append(outcome.Removed, mapDeletionRecordDTO(record))
	}
	return DeletionConfirmResult{Outcome: outcome}, nil
}

func mapDeletionPreviewDTO(preview apicontract.DeletionPreviewResponse) DeletionPreviewDTO {
	mapped := DeletionPreviewDTO{
		TargetType:          preview.TargetType,
		TargetID:            preview.TargetID,
		TargetUUID:          preview.TargetUUID,
		DocumentNumber:      preview.DocumentNumber,
		DocumentNumberLabel: preview.DocumentNumberLabel,
		QuoteNumber:         preview.QuoteNumber,
		PONumber:            preview.PONumber,
		CustomerName:        preview.CustomerName,
		State:               preview.State,
		SourceMissing:       preview.SourceMissing,
		Version:             preview.Version,
		Fingerprint:         preview.Fingerprint,
		Scopes:              make([]DeletionScopeDTO, 0, len(preview.Scopes)),
	}
	for _, plan := range preview.Scopes {
		mapped.Scopes = append(mapped.Scopes, DeletionScopeDTO{
			Scope:             plan.Scope,
			Available:         plan.Available,
			UnavailableReason: plan.UnavailableReason,
			RequiresChallenge: plan.RequiresChallenge,
			Removes:           mapDeletionRecordsDTO(plan.Removes),
			Preserves:         mapDeletionRecordsDTO(plan.Preserves),
		})
	}
	return mapped
}

func mapDeletionRecordsDTO(records []apicontract.DeletionRecordRow) []DeletionRecordDTO {
	mapped := make([]DeletionRecordDTO, 0, len(records))
	for _, record := range records {
		mapped = append(mapped, mapDeletionRecordDTO(record))
	}
	return mapped
}

func mapDeletionRecordDTO(record apicontract.DeletionRecordRow) DeletionRecordDTO {
	return DeletionRecordDTO{
		Type:             record.Type,
		ID:               record.ID,
		UUID:             record.UUID,
		DocumentNumber:   record.DocumentNumber,
		SourceReference:  record.SourceReference,
		Label:            record.Label,
		State:            record.State,
		Version:          record.Version,
		Revisions:        append(make([]int16, 0, len(record.Revisions)), record.Revisions...),
		DocumentVersions: record.DocumentVersions,
		HistoryEntries:   record.HistoryEntries,
	}
}
