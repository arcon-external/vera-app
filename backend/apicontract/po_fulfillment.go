package apicontract

import "vera-app/backend/poreport"

const PurchaseOrderFulfillmentPath = "/v1/reports/purchase-orders/fulfillment"

const PurchaseOrderFulfillmentPageSizeParam = "page_size"

type PurchaseOrderFulfillmentPage = poreport.FulfillmentPage

type PurchaseOrderFulfillmentQuery = poreport.FulfillmentQuery

type PurchaseOrderFulfillmentQuotation = poreport.FulfillmentQuotation

type PurchaseOrderFulfillmentItem = poreport.FulfillmentItem

type PurchaseOrderFulfillmentContribution = poreport.FulfillmentContribution

type PurchaseOrderFulfillmentExtraExpense = poreport.FulfillmentExtraExpense

type PurchaseOrderFulfillmentStatus = poreport.FulfillmentStatus

const (
	FulfillmentStatusOpen            = poreport.FulfillmentStatusOpen
	FulfillmentStatusExpiredUnclosed = poreport.FulfillmentStatusExpiredUnclosed
	FulfillmentStatusAllBought       = poreport.FulfillmentStatusAllBought
	FulfillmentStatusClosed          = poreport.FulfillmentStatusClosed
	FulfillmentStatusAll             = poreport.FulfillmentStatusAll
)
