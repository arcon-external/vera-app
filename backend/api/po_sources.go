package api

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

// Issue #467: the read surface shared by both PO entry paths. Step one lists
// issued Quotations (15 per page, searchable); step two lists one Quotation's
// issued revisions; confirm revalidates the exact pair. Every route reuses the
// session middleware and reads the store, so pagination, search and the final
// check all see the same rows the PO link will be built against.

// listPOSources serves the selector's first step.
func (s *Server) listPOSources(context echo.Context) error {
	// queue=awaiting (issue #741) is the dedicated waiting-for-a-PO population:
	// it has its own fixed filters and must not be mixed with the selector's
	// hideUsed or repair exclusion, nor silently accept an unknown queue name.
	queue := ""
	if values, present := context.QueryParams()["queue"]; present {
		if len(values) != 1 || values[0] != store.POSourceQueueAwaiting {
			return context.JSON(http.StatusBadRequest, map[string]string{
				"error": "queue must be awaiting",
				"code":  "invalid_query",
			})
		}
		if context.QueryParams().Has("hideUsed") || context.QueryParams().Has("excludePOId") {
			return context.JSON(http.StatusBadRequest, map[string]string{
				"error": "queue=awaiting cannot be combined with hideUsed or excludePOId",
				"code":  "invalid_query",
			})
		}
		queue = store.POSourceQueueAwaiting
	}
	page := 1
	if raw := context.QueryParam("page"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid page"})
		}
		page = parsed
	}
	hideUsed := false
	if raw := context.QueryParam("hideUsed"); raw != "" {
		parsed, err := strconv.ParseBool(raw)
		if err != nil {
			return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid hideUsed"})
		}
		hideUsed = parsed
	}
	// #475 repair mode. The excluded record's own Quotation must stay
	// selectable, and that exemption is an admin operation: a staff member who
	// should not repair anything must not even be handed the list. The normal
	// entry path sends no parameter and keeps its ordinary session gate.
	excludePOID := int64(0)
	if raw := context.QueryParam("excludePOId"); raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || parsed < 1 {
			return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid excludePOId"})
		}
		if requestUser(context).Role != "admin" {
			return context.JSON(http.StatusForbidden, map[string]string{
				"error": "repairing a purchase order source link requires an administrator",
				"code":  "po_repair_forbidden",
			})
		}
		excludePOID = parsed
	}

	requestContext, err := s.organizationContext(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "resolve organization"})
	}
	var quotations []store.POSourceQuotation
	var total int
	if queue == store.POSourceQueueAwaiting {
		quotations, total, err = s.database.ListAwaitingPOSourceQuotations(
			requestContext, page, context.QueryParam("search"))
	} else {
		quotations, total, err = s.database.ListPOSourceQuotations(
			requestContext, page, context.QueryParam("search"), hideUsed, excludePOID)
	}
	if errors.Is(err, store.ErrPurchaseOrderNotFound) {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "purchase order not found"})
	}
	if errors.Is(err, store.ErrPOSourceInvalid) {
		// A page whose offset cannot be represented is malformed input, not a
		// server failure (issue #483).
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid page"})
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list quotation sources"})
	}

	rows := make([]apicontract.POSourceQuotationRow, 0, len(quotations))
	for _, quotation := range quotations {
		rows = append(rows, mapPOSourceQuotation(quotation))
	}
	// Divide before adding: `total + 14` is the same add-before-divide class
	// as the old offset. COUNT(*) cannot reach MaxInt-14 in a real table, but
	// the safe form costs nothing and leaves no wrapping arithmetic here.
	totalPages := total / store.POSourcePageSize
	if total%store.POSourcePageSize != 0 {
		totalPages++
	}
	if totalPages < 1 {
		// One empty page, not "page 1 of 0": the selector still shows its
		// empty state with working pagination controls.
		totalPages = 1
	}
	return context.JSON(http.StatusOK, apicontract.POSourceListResponse{
		Quotations: rows,
		Page:       page,
		PageSize:   store.POSourcePageSize,
		Total:      total,
		TotalPages: totalPages,
	})
}

func mapPOSourceQuotation(quotation store.POSourceQuotation) apicontract.POSourceQuotationRow {
	row := apicontract.POSourceQuotationRow{
		ID:                  quotation.ID,
		QuoteNumber:         quotation.QuoteNumber,
		Subject:             quotation.Subject,
		CustomerName:        quotation.CustomerName,
		LatestRevision:      quotation.LatestRevision,
		IssuedRevisionCount: quotation.IssuedRevisionCount,
	}
	row.AllBought = quotation.AllBought
	row.LeafCount = quotation.LeafCount
	row.RemainingLeafCount = quotation.RemainingLeafCount
	row.SavedPOCount = quotation.SavedPOCount
	row.DraftPOCount = quotation.DraftPOCount
	row.LegacyHeaderDiscount = quotation.LegacyHeaderDiscount
	row.Closed = quotation.Closed
	row.ClosedAt = optionalRFC3339(quotation.ClosedAt)
	row.ClosedReason = quotation.ClosedReason
	row.ValidUntil = optionalDate(quotation.ValidUntil)
	row.ExpiredUnclosed = quotation.ExpiredUnclosed
	if quotation.ActivePO != nil {
		row.ActivePO = &apicontract.POSourceActivePORow{
			ID:    quotation.ActivePO.ID,
			State: quotation.ActivePO.State,
		}
	}
	return row
}

// listPOSourceRevisions serves the selector's second step. Every stored
// revision is issued: unsaved drafts never enter quotation_revisions.
func (s *Server) listPOSourceRevisions(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	detail, err := s.database.ListPOSourceRevisions(context.Request().Context(), id)
	if errors.Is(err, store.ErrPOSourceNotFound) {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "quotation not found"})
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list quotation revisions"})
	}
	revisions := make([]apicontract.POSourceRevisionRow, 0, len(detail.Revisions))
	for _, revision := range detail.Revisions {
		revisions = append(revisions, apicontract.POSourceRevisionRow{
			Revision: revision.Revision,
			IssuedAt: revision.IssuedAt.Format(time.RFC3339),
		})
	}
	return context.JSON(http.StatusOK, apicontract.POSourceRevisionsResponse{
		QuotationID:  detail.ID,
		QuoteNumber:  detail.QuoteNumber,
		Subject:      detail.Subject,
		CustomerName: detail.CustomerName,
		Revisions:    revisions,
	})
}

// getPOSourceOccupancy is the archived Quotation detail's occupancy read
// (issue #499). It answers for one Quotation, not one revision: the one record
// occupying the whole Quotation, or a null activePO when it is free. The
// detail page uses the answer to choose Create PO from this Quotation, Open PO
// draft, or View PO; creation itself still re-checks occupancy in its
// transaction, so this read is never the guard.
func (s *Server) getPOSourceOccupancy(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	requestContext, err := s.organizationContext(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "resolve organization"})
	}
	occupancy, err := s.database.GetPOSourceOccupancy(requestContext, id)
	if errors.Is(err, store.ErrPOSourceNotFound) {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "quotation not found"})
	}
	if errors.Is(err, store.ErrPOSourceInvalid) {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read purchase order occupancy"})
	}
	response := apicontract.POSourceOccupancyResponse{
		QuotationID:          occupancy.QuotationID,
		AllBought:            occupancy.AllBought,
		RemainingLeafCount:   occupancy.RemainingLeafCount,
		SavedPOCount:         occupancy.SavedPOCount,
		DraftPOCount:         occupancy.DraftPOCount,
		LegacyHeaderDiscount: occupancy.LegacyHeaderDiscount,
		Closed:               occupancy.Closed,
		ClosedAt:             optionalRFC3339(occupancy.ClosedAt),
		ClosedReason:         occupancy.ClosedReason,
		ClosedByName:         occupancy.ClosedByName,
		ValidUntil:           optionalDate(occupancy.ValidUntil),
		ExpiredUnclosed:      occupancy.ExpiredUnclosed,
	}
	if occupancy.ActivePO != nil {
		response.ActivePO = &apicontract.POSourceActivePORow{
			ID:    occupancy.ActivePO.ID,
			State: occupancy.ActivePO.State,
		}
	}
	return context.JSON(http.StatusOK, response)
}

// getPOSourceAvailability serves the workspace's bought-state read (#651):
// quoted, saved-bought, draft, remaining and over-bought quantities for each
// leaf of the requested revision (latest when the query omits it). The response
// carries customer-facing sell values only; supplier cost never leaves the
// report store.
func (s *Server) getPOSourceAvailability(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	requestContext, err := s.organizationContext(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "resolve organization"})
	}
	revision := int16(-1)
	if raw := context.QueryParam("revision"); raw != "" {
		parsed, parseErr := strconv.ParseInt(raw, 10, 16)
		if parseErr != nil || parsed < 0 {
			return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid revision"})
		}
		revision = int16(parsed)
	}
	var availability store.QuotationAvailability
	if revision < 0 {
		availability, err = s.database.GetQuotationAvailability(requestContext, id)
	} else {
		availability, err = s.database.GetQuotationAvailabilityForRevision(requestContext, id, revision)
	}
	if errors.Is(err, store.ErrPOSourceNotFound) || errors.Is(err, store.ErrPurchaseOrderSourceNotFound) {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "quotation not found"})
	}
	if errors.Is(err, store.ErrPOSourceInvalid) || errors.Is(err, store.ErrPurchaseOrderInvalid) {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read quotation availability"})
	}
	rows := make([]apicontract.POSourceAvailabilityItemRow, 0, len(availability.Items))
	for _, item := range availability.Items {
		rows = append(rows, apicontract.POSourceAvailabilityItemRow{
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
	return context.JSON(http.StatusOK, apicontract.POSourceAvailabilityResponse{
		QuotationID:          availability.QuotationID,
		RevisionNumber:       availability.RevisionNumber,
		LatestRevision:       availability.LatestRevision,
		AllBought:            availability.AllBought,
		LegacyHeaderDiscount: availability.LegacyHeaderDiscount,
		SavedPOCount:         availability.SavedPOCount,
		DraftPOCount:         availability.DraftPOCount,
		Closed:               availability.Closed,
		ClosedAt:             optionalRFC3339(availability.ClosedAt),
		ClosedReason:         availability.ClosedReason,
		ValidUntil:           optionalDate(availability.ValidUntil),
		ExpiredUnclosed:      availability.ExpiredUnclosed,
		Items:                rows,
	})
}

// validatePOSource is the selector's confirm gate. The exact pair must still
// exist and be issued, checked after the user has spent time choosing. A
// well-formed request always answers 200 with the outcome in the body, so the
// modal can show "no longer available" without treating it as a transport
// failure.
func (s *Server) validatePOSource(context echo.Context) error {
	var request apicontract.POSourceValidateRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	// Revision 0 is issued revision zero, not a missing value: an absent or
	// null field arrives as nil and is rejected rather than read as zero.
	if request.QuotationID < 1 || request.RevisionNumber == nil || *request.RevisionNumber < 0 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation source"})
	}
	revisionNumber := *request.RevisionNumber
	validation, err := s.database.ValidatePOSource(
		context.Request().Context(), request.QuotationID, revisionNumber)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "validate quotation source"})
	}
	response := apicontract.POSourceValidationResponse{
		Valid:          validation.Valid,
		Reason:         validation.Reason,
		QuotationID:    request.QuotationID,
		RevisionNumber: revisionNumber,
	}
	if validation.Quotation.ID > 0 {
		row := mapPOSourceQuotation(validation.Quotation)
		response.Quotation = &row
	}
	return context.JSON(http.StatusOK, response)
}
