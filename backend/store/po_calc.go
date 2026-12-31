package store

import (
	"errors"
	"fmt"
	"math/big"
)

const (
	MaxDiscountPercent = 100

	MaxExactMinor int64 = 1<<53 - 1

	ppnRateBps int16 = 1100
)

type PurchaseOrderCalcLine struct {
	QuantityScaled  int64
	UnitPriceMinor  int64
	DiscountEnabled bool
	DiscountPercent int16
	GrossMinor      int64
	DiscountMinor   int64
	NetMinor        int64
}

type PurchaseOrderCalcInput struct {
	Lines            []PurchaseOrderCalcLine
	DiscountPercent  int16
	PpnBps           int16
	AdjustmentMinor  int64
	AdjustmentReason string
}

type PurchaseOrderCalc struct {
	Lines              []PurchaseOrderCalcLine
	SubtotalMinor      int64
	DiscountMinor      int64
	AfterDiscountMinor int64
	PpnBps             int16
	PpnMinor           int64
	AdjustmentMinor    int64
	AdjustmentReason   string
	GrandTotalMinor    int64
}

func CalculatePurchaseOrder(input PurchaseOrderCalcInput) (PurchaseOrderCalc, error) {
	if input.PpnBps < 0 || input.PpnBps > 10000 {
		return PurchaseOrderCalc{}, fmt.Errorf(
			"%w: PPN rate must be between 0 and 10000 basis points", ErrPurchaseOrderInvalid)
	}
	lines := make([]PurchaseOrderCalcLine, len(input.Lines))
	subtotal := new(big.Int)
	for index, item := range input.Lines {
		if item.QuantityScaled <= 0 {
			return PurchaseOrderCalc{}, fmt.Errorf(
				"%w: line %d quantity must be positive", ErrPurchaseOrderInvalid, index+1)
		}
		if item.QuantityScaled > MaxExactMinor {
			return PurchaseOrderCalc{}, fmt.Errorf(
				"%w: line %d quantity exceeds the supported amount range",
				ErrPurchaseOrderInvalid, index+1)
		}
		if item.UnitPriceMinor < 0 {
			return PurchaseOrderCalc{}, fmt.Errorf(
				"%w: line %d unit price must not be negative", ErrPurchaseOrderInvalid, index+1)
		}
		if item.UnitPriceMinor > MaxExactMinor {
			return PurchaseOrderCalc{}, fmt.Errorf(
				"%w: line %d unit price exceeds the supported amount range",
				ErrPurchaseOrderInvalid, index+1)
		}
		if item.DiscountPercent < 0 || item.DiscountPercent > MaxDiscountPercent {
			return PurchaseOrderCalc{}, fmt.Errorf(
				"%w: line %d discount must be between 0 and %d percent",
				ErrPurchaseOrderInvalid, index+1, MaxDiscountPercent)
		}

		gross, err := poMulDiv(item.QuantityScaled, item.UnitPriceMinor, QuantityScale, true)
		if err != nil {
			return PurchaseOrderCalc{}, fmt.Errorf("line %d gross: %w", index+1, err)
		}
		discount := int64(0)
		if item.DiscountEnabled && item.DiscountPercent > 0 {
			discount, err = poMulDiv(gross, int64(item.DiscountPercent), 100, false)
			if err != nil {
				return PurchaseOrderCalc{}, fmt.Errorf("line %d discount: %w", index+1, err)
			}
		}
		net := gross - discount
		lines[index] = PurchaseOrderCalcLine{
			QuantityScaled:  item.QuantityScaled,
			UnitPriceMinor:  item.UnitPriceMinor,
			DiscountEnabled: item.DiscountEnabled,
			DiscountPercent: item.DiscountPercent,
			GrossMinor:      gross,
			DiscountMinor:   discount,
			NetMinor:        net,
		}
		subtotal.Add(subtotal, big.NewInt(net))
	}

	subtotalMinor, err := poCheckedInt64(subtotal, "subtotal")
	if err != nil {
		return PurchaseOrderCalc{}, err
	}
	ppnMinor, err := poMulDiv(subtotalMinor, int64(input.PpnBps), 10000, false)
	if err != nil {
		return PurchaseOrderCalc{}, fmt.Errorf("PPN: %w", err)
	}

	grand := new(big.Int).SetInt64(subtotalMinor)
	grand.Add(grand, big.NewInt(ppnMinor))
	grandTotal, err := poCheckedInt64(grand, "grand total")
	if err != nil {
		return PurchaseOrderCalc{}, err
	}

	return PurchaseOrderCalc{
		Lines:              lines,
		SubtotalMinor:      subtotalMinor,
		DiscountMinor:      0,
		AfterDiscountMinor: subtotalMinor,
		PpnBps:             input.PpnBps,
		PpnMinor:           ppnMinor,
		AdjustmentMinor:    0,
		AdjustmentReason:   "",
		GrandTotalMinor:    grandTotal,
	}, nil
}

func PurchaseOrderPPNBps(zone, taxType, serviceCategory, legacyCategory string) (int16, error) {
	if taxType == "" {
		if zone == "FTZ" {
			if legacyCategory != "" {
				return 0, fmt.Errorf("%w: an FTZ purchase order must not carry a tax category",
					ErrPurchaseOrderInvalid)
			}
			taxType = "Goods"
		} else {
			mappedType, mappedCategory, ok := legacyPOToTaxType(legacyCategory)
			if !ok {
				return 0, fmt.Errorf(
					"%w: a Non-FTZ purchase order needs a goods or services tax category",
					ErrPurchaseOrderInvalid)
			}
			taxType, serviceCategory = mappedType, mappedCategory
		}
	}
	switch zone {
	case "FTZ", "NonFTZ":
	default:
		return 0, fmt.Errorf("%w: unknown tax zone %q", ErrPurchaseOrderInvalid, zone)
	}
	switch taxType {
	case "Goods":
		if serviceCategory != "" {
			return 0, fmt.Errorf("%w: goods must not carry a service category",
				ErrPurchaseOrderInvalid)
		}
		if zone == "NonFTZ" {
			return ppnRateBps, nil
		}
		return 0, nil
	case "Services":
		switch serviceCategory {
		case "NonConstruction", "Construction":
			return 0, nil
		default:
			return 0, fmt.Errorf("%w: services need a service category",
				ErrPurchaseOrderInvalid)
		}
	default:
		return 0, fmt.Errorf("%w: unknown tax type %q", ErrPurchaseOrderInvalid, taxType)
	}
}

func legacyPOToTaxType(category string) (taxType, serviceCategory string, ok bool) {
	switch category {
	case "SupplyOnly":
		return "Goods", "", true
	case "SupplyInstall":
		return "Services", "NonConstruction", true
	case "SupplyInstallConstruction":
		return "Services", "Construction", true
	default:
		return "", "", false
	}
}

func poMulDiv(left, right, denominator int64, halfUp bool) (int64, error) {
	if denominator <= 0 {
		return 0, errors.New("non-positive denominator")
	}
	product := new(big.Int).Mul(big.NewInt(left), big.NewInt(right))
	divisor := big.NewInt(denominator)
	quotient, remainder := new(big.Int).QuoRem(product, divisor, new(big.Int))
	if halfUp {
		twiceRemainder := new(big.Int).Abs(remainder)
		twiceRemainder.Lsh(twiceRemainder, 1)
		if twiceRemainder.Cmp(divisor) >= 0 {
			if product.Sign() < 0 {
				quotient.Sub(quotient, big.NewInt(1))
			} else {
				quotient.Add(quotient, big.NewInt(1))
			}
		}
	}
	return poCheckedInt64(quotient, "amount")
}

func poCheckedInt64(value *big.Int, stage string) (int64, error) {
	if !value.IsInt64() ||
		value.Cmp(big.NewInt(MaxExactMinor)) > 0 ||
		value.Cmp(big.NewInt(-MaxExactMinor)) < 0 {
		return 0, fmt.Errorf("%w: %s exceeds the supported amount range",
			ErrPurchaseOrderInvalid, stage)
	}
	return value.Int64(), nil
}
