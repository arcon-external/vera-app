package store

import (
	"fmt"
	"strings"
)

const (
	PurchaseOrderBusinessCategoryUnassigned    = ""
	PurchaseOrderBusinessCategoryFm            = "FM"
	PurchaseOrderBusinessCategoryFab           = "FAB"
	PurchaseOrderBusinessCategorySupplyGeneral = "SUPPLY_GEN"
	PurchaseOrderBusinessCategoryOthers        = "OTHERS"
)

func isPurchaseOrderBusinessCategory(value string) bool {
	switch value {
	case PurchaseOrderBusinessCategoryFm,
		PurchaseOrderBusinessCategoryFab,
		PurchaseOrderBusinessCategorySupplyGeneral,
		PurchaseOrderBusinessCategoryOthers:
		return true
	default:
		return false
	}
}

func NormalizePurchaseOrderBusinessCategory(value string) (string, error) {
	candidate := strings.TrimSpace(value)
	if candidate == PurchaseOrderBusinessCategoryUnassigned {
		return PurchaseOrderBusinessCategoryUnassigned, nil
	}
	if isPurchaseOrderBusinessCategory(candidate) {
		return candidate, nil
	}
	return PurchaseOrderBusinessCategoryUnassigned, fmt.Errorf(
		"%w: business category %q must be one of FM, FAB, SUPPLY_GEN or OTHERS",
		ErrPurchaseOrderInvalid, value)
}
