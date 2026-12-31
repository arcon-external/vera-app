package backend

import "fmt"

const (
	TaxZoneFTZ    = "FTZ"
	TaxZoneNonFTZ = "NonFTZ"
)

const (
	TaxTypeGoods    = "Goods"
	TaxTypeServices = "Services"
)

const (
	ServiceCategoryNonConstruction = "NonConstruction"
	ServiceCategoryConstruction    = "Construction"
)

const (
	TaxCategorySupplyOnly                = "SupplyOnly"
	TaxCategorySupplyInstall             = "SupplyInstall"
	TaxCategorySupplyInstallConstruction = "SupplyInstallConstruction"
)

const (
	ppnRateBps               = 1100
	servicesNonConstrRateBps = 200
	servicesConstrRateBps    = 175
)

var taxLabels = map[string]string{
	"GoodsFTZ":                "Goods - FTZ (0%)",
	"GoodsNonFTZ":             "Goods - PPN 11%",
	"ServicesNonConstruction": "Services - Non-construction 2% PPh23",
	"ServicesConstruction":    "Services - Construction 1.75% PPh23",
}

func resolveTax(zone, taxType, serviceCategory string) (ppnBps, servicesBps uint16, label string, err error) {
	switch zone {
	case TaxZoneFTZ, TaxZoneNonFTZ:
	default:
		return 0, 0, "", fmt.Errorf("invalid tax zone: %q", zone)
	}
	switch taxType {
	case TaxTypeGoods:
		if serviceCategory != "" {
			return 0, 0, "", fmt.Errorf("goods must not have a service category")
		}
		if zone == TaxZoneNonFTZ {
			return ppnRateBps, 0, taxLabels["GoodsNonFTZ"], nil
		}
		return 0, 0, taxLabels["GoodsFTZ"], nil
	case TaxTypeServices:
		switch serviceCategory {
		case ServiceCategoryNonConstruction:
			return 0, servicesNonConstrRateBps, taxLabels["ServicesNonConstruction"], nil
		case ServiceCategoryConstruction:
			return 0, servicesConstrRateBps, taxLabels["ServicesConstruction"], nil
		default:
			return 0, 0, "", fmt.Errorf("services require a category: %q", serviceCategory)
		}
	default:
		return 0, 0, "", fmt.Errorf("invalid tax type: %q", taxType)
	}
}

func legacyTaxCategoryToNew(category string) (taxType, serviceCategory string, ok bool) {
	switch category {
	case TaxCategorySupplyOnly:
		return TaxTypeGoods, "", true
	case TaxCategorySupplyInstall:
		return TaxTypeServices, ServiceCategoryNonConstruction, true
	case TaxCategorySupplyInstallConstruction:
		return TaxTypeServices, ServiceCategoryConstruction, true
	default:
		return "", "", false
	}
}

func taxRateFor(zone, category string) (uint16, string, error) {
	if zone == TaxZoneFTZ {
		if category == "" {
			return 0, "FTZ (0%)", nil
		}
		return 0, "", fmt.Errorf("FTZ must not have a tax category")
	}
	taxType, serviceCategory, ok := legacyTaxCategoryToNew(category)
	if !ok {
		return 0, "", fmt.Errorf("invalid tax category for Non-FTZ: %q", category)
	}
	ppnBps, servicesBps, label, err := resolveTax(zone, taxType, serviceCategory)
	if err != nil {
		return 0, "", err
	}
	return ppnBps + servicesBps, label, nil
}

func calcTax(grandTotal uint64, bps uint16) uint64 {
	return grandTotal * uint64(bps) / 10000
}
