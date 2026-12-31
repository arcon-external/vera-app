package apicontract

import "vera-app/backend/poreport"

const PurchaseOrderReportPath = "/v1/reports/purchase-orders"

type PurchaseOrderReport = poreport.Report

type PurchaseOrderReportQuery = poreport.Query
