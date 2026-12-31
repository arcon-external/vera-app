package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/apicontract"
	"vera-app/backend/currency"
	"vera-app/backend/poreport"
)

const (
	fulfillmentErrorInvalid         = "purchase_order_fulfillment_invalid"
	fulfillmentErrorValueOutOfRange = "purchase_order_fulfillment_value_out_of_range"
)

func (s *Server) getPurchaseOrderFulfillment(context echo.Context) error {
	requestContext, err := s.organizationContext(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "resolve organization"})
	}
	profile, err := s.database.GetCompanyProfile(requestContext)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read company profile"})
	}

	page := 1
	if raw := context.QueryParam("page"); raw != "" {
		parsed, err := strconv.Atoi(strings.TrimSpace(raw))
		if err != nil || parsed < 1 {
			return fulfillmentError(context, http.StatusBadRequest, fulfillmentErrorInvalid,
				"page must be a positive integer")
		}
		page = parsed
	}
	pageSize := 0
	if raw := context.QueryParam(apicontract.PurchaseOrderFulfillmentPageSizeParam); raw != "" {
		parsed, err := strconv.Atoi(strings.TrimSpace(raw))
		if err != nil {
			return fulfillmentError(context, http.StatusBadRequest, fulfillmentErrorInvalid,
				"page_size must be a whole number")
		}
		pageSize = parsed
	}

	raw := poreport.FulfillmentQuery{
		Currency: context.QueryParam("currency"),
		Status:   context.QueryParam("status"),
		Search:   context.QueryParam("search"),
		Page:     page,
		PageSize: pageSize,
	}
	if strings.TrimSpace(raw.Currency) == "" {
		raw.Currency = profile.Currency
	}
	query, err := poreport.NormalizeFulfillmentQuery(raw)
	if err != nil {
		return fulfillmentError(context, http.StatusBadRequest, fulfillmentErrorInvalid, err.Error())
	}
	info, ok := currency.Lookup(query.Currency)
	if !ok {
		return fulfillmentError(context, http.StatusBadRequest, fulfillmentErrorInvalid,
			"currency "+query.Currency+" is not in the supported catalogue")
	}
	query.Currency = info.Code

	fulfillment, err := s.database.ReportPurchaseOrderFulfillment(requestContext, query, time.Now())
	if err != nil {
		switch {
		case errors.Is(err, poreport.ErrInvalid):
			return fulfillmentError(context, http.StatusBadRequest, fulfillmentErrorInvalid, err.Error())
		case errors.Is(err, poreport.ErrValueOutOfRange):
			return fulfillmentError(context, http.StatusUnprocessableEntity,
				fulfillmentErrorValueOutOfRange, err.Error())
		default:
			return context.JSON(http.StatusInternalServerError,
				map[string]string{"error": "read purchase order fulfillment"})
		}
	}
	return context.JSON(http.StatusOK, apicontract.PurchaseOrderFulfillmentPage(fulfillment))
}

func fulfillmentError(context echo.Context, status int, code, message string) error {
	return context.JSON(status, map[string]string{
		"error": message,
		"code":  code,
	})
}
