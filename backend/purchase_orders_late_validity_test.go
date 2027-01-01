package backend

import (
	"errors"
	"testing"

	"vera-app/backend/apiclient"
	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

func TestLateValidityDTOWiring(t *testing.T) {
	acceptedAt := "2026-04-02T03:00:00Z"
	acceptedBy := int64(3)
	daysPast := int(4)
	receivedDate := "2026-04-01"
	validUntil := "2026-03-31"
	row := apicontract.PurchaseOrderRow{
		ID:                       1,
		UUID:                     "uuid",
		State:                    "draft",
		ReceivedDate:             receivedDate,
		LateValidityAcceptedAt:   &acceptedAt,
		LateValidityAcceptedBy:   &acceptedBy,
		LateValidityDaysPast:     &daysPast,
		LateValidityNote:         "Customer sent PO late",
		LateValidityReceivedDate: &receivedDate,
		LateValidityValidUntil:   &validUntil,
	}
	dto := mapPurchaseOrderDTO(row)
	if dto.LateValidityAcceptedAt == nil || *dto.LateValidityAcceptedAt != acceptedAt ||
		dto.LateValidityAcceptedBy == nil || *dto.LateValidityAcceptedBy != acceptedBy ||
		dto.LateValidityDaysPast == nil || *dto.LateValidityDaysPast != daysPast ||
		dto.LateValidityNote == nil || *dto.LateValidityNote != "Customer sent PO late" ||
		dto.LateValidityReceivedDate == nil || *dto.LateValidityReceivedDate != receivedDate ||
		dto.LateValidityValidUntil == nil || *dto.LateValidityValidUntil != validUntil {
		t.Fatalf("late DTO = %+v; want all six mapped", dto)
	}
	emptyDTO := mapPurchaseOrderDTO(apicontract.PurchaseOrderRow{
		ID:           2,
		UUID:         "uuid-2",
		State:        "draft",
		ReceivedDate: receivedDate,
	})
	if emptyDTO.LateValidityAcceptedAt != nil || emptyDTO.LateValidityAcceptedBy != nil ||
		emptyDTO.LateValidityDaysPast != nil || emptyDTO.LateValidityNote != nil ||
		emptyDTO.LateValidityReceivedDate != nil || emptyDTO.LateValidityValidUntil != nil {
		t.Fatalf("empty late DTO = %+v; want all optional nil", emptyDTO)
	}
	review := mapPurchaseOrderReviewDTO(apicontract.PurchaseOrderReviewRow{
		Order:            row,
		PastValidity:     true,
		ValidUntil:       &validUntil,
		DaysPastValidity: daysPast,
	})
	if !review.PastValidity || review.ValidUntil == nil || *review.ValidUntil != validUntil ||
		review.DaysPastValidity != daysPast {
		t.Fatalf("review warning DTO = %+v; want warning fields mapped", review)
	}
	draftLinkReview := mapPurchaseOrderDraftLinkReviewDTO(apicontract.PurchaseOrderDraftLinkReviewRow{
		Order:            row,
		PastValidity:     true,
		ValidUntil:       &validUntil,
		DaysPastValidity: daysPast,
	})
	if !draftLinkReview.PastValidity || draftLinkReview.ValidUntil == nil ||
		*draftLinkReview.ValidUntil != validUntil ||
		draftLinkReview.DaysPastValidity != daysPast {
		t.Fatalf("draft link review warning DTO = %+v; want warning fields mapped", draftLinkReview)
	}
}

func TestPurchaseOrderWriteFailureCarriesStructuredExpiry(t *testing.T) {
	err := &apiclient.StatusError{
		StatusCode: 409,
		Code:       "quotation_expired",
		Message:    store.ErrQuotationExpired.Error(),
		Expired: &apiclient.ExpiredInfo{
			ValidUntil:       "2026-03-31",
			DaysPastValidity: 4,
		},
	}
	result, returned := purchaseOrderWriteFailure(err)
	if returned != nil {
		t.Fatalf("purchaseOrderWriteFailure returned error %v; want nil error", returned)
	}
	if result.Expired == nil || result.Expired.ValidUntil != "2026-03-31" ||
		result.Expired.DaysPastValidity != 4 {
		t.Fatalf("write failure result = %+v; want structured expiry", result)
	}
	if result.Order != nil || result.Conflict != nil {
		t.Errorf("write failure result = %+v; want only expiry set", result)
	}
	generic := errors.New("network down")
	other, otherErr := purchaseOrderWriteFailure(generic)
	if !errors.Is(otherErr, generic) {
		t.Errorf("generic failure error = %v; want %v", otherErr, generic)
	}
	if other.Order != nil || other.Expired != nil || other.Conflict != nil {
		t.Errorf("generic failure result = %+v; want empty result", other)
	}
}
