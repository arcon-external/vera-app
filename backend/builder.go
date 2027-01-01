package backend

import (
	"fmt"
	"time"

	"vera-app/backend/render/quotation"
)

func applyMarkup(cost uint64, margin uint16) uint64 {
	return cost + cost*uint64(margin)/100
}

func packageDiscountPercent(listSum, discountSum uint64) uint16 {
	if listSum == 0 {
		return 0
	}
	return uint16(discountSum * 100 / listSum)
}

func applyDiscount(price uint64, discount uint16) uint64 {
	return price - price*uint64(discount)/100
}

type PricingSummary struct {
	OriginalSubtotal          uint64
	OriginalDiscount          uint64
	OriginalGrand             uint64
	MarginalizedSubtotal      uint64
	MarginalizedDiscount      uint64
	RowDiscountTotal          uint64
	MarginalizedGrand         uint64
	TaxAmount                 uint64
	MarginalizedGrandAfterTax uint64
	ProfitAmount              int64
	NettProfit                int64
	PpnAmount                 uint64
	CustomerGrandTotal        uint64
}

func assignIdentityNumbers(where string, submitted []uint32) ([]uint32, error) {
	seen := make(map[uint32]struct{}, len(submitted))
	var highest uint32
	for _, no := range submitted {
		if no == 0 {
			continue
		}
		if _, duplicate := seen[no]; duplicate {
			return nil, fmt.Errorf("%s: number %d is used more than once", where, no)
		}
		seen[no] = struct{}{}
		if no > highest {
			highest = no
		}
	}

	assigned := make([]uint32, len(submitted))
	next := highest
	for i, no := range submitted {
		if no != 0 {
			assigned[i] = no
			continue
		}
		next++
		if next == 0 {
			return nil, fmt.Errorf("%s: no number is available above the highest submitted number", where)
		}
		assigned[i] = next
	}
	return assigned, nil
}

func buildItems(inputItems []QuotationItemInput, currencyCode string) ([]QuotationItem, error) {
	submitted := make([]uint32, len(inputItems))
	for i := range inputItems {
		submitted[i] = inputItems[i].No
	}
	numbers, err := assignIdentityNumbers("item numbers", submitted)
	if err != nil {
		return nil, err
	}
	items := make([]QuotationItem, 0, len(inputItems))
	for key, itemInput := range inputItems {
		item := newQuotationItem(
			itemInput.Description,
			itemInput.Qty,
			itemInput.UoM,
			itemInput.UnitPrice,
			currencyCode,
		)
		item.ShowSubPrices = itemInput.ShowSubPrices
		if itemInput.MarginEnabled || itemInput.DiscountEnabled {
			priced := priceLine(item.OriginalUnitPrice, item.Qty,
				itemInput.MarginPercent, itemInput.MarginEnabled,
				itemInput.DiscountPercent, itemInput.DiscountEnabled,
				currencyCode)
			item.ListUnitPrice = priced.ListUnitPrice
			item.ListTotal = priced.ListTotal
			item.UnitPrice = priced.UnitPrice
			item.Total = priced.Total
			item.DiscountAmount = priced.DiscountAmount
			item.DisplayUnitPrice = priced.DisplayUnitPrice
			item.DisplayTotal = priced.DisplayTotal
			item.DisplayListUnitPrice = priced.DisplayListUnitPrice
			item.DisplayDiscount = priced.DisplayDiscount
			item.DisplayMarginAmount = priced.DisplayMarginAmount
			item.MarginAmount = priced.MarginAmount
			item.MarginEnabled = priced.MarginEnabled
			item.MarginPercent = priced.MarginPercent
			item.DiscountEnabled = priced.DiscountEnabled
			item.DiscountPercent = priced.DiscountPercent
		} else {
			item.MarginEnabled = false
			item.MarginPercent = itemInput.MarginPercent
		}

		item.No = numbers[key]
		if len(itemInput.SubItems) > 0 {
			item.SubItems, err = buildSubItems(item.No, itemInput.SubItems, currencyCode)
			if err != nil {
				return nil, err
			}
			var costSum, sellSum, listSum, discountSum uint64
			for _, sub := range item.SubItems {
				costSum += sub.OriginalTotal
				sellSum += sub.Total
				listSum += sub.ListUnitPrice * uint64(sub.Qty)
				discountSum += sub.DiscountAmount
			}
			item.OriginalUnitPrice = costSum
			item.OriginalTotal = costSum
			item.ListUnitPrice = listSum
			item.ListTotal = listSum
			item.UnitPrice = sellSum
			item.Total = sellSum
			item.DiscountAmount = discountSum
			item.DiscountEnabled = discountSum > 0
			item.DiscountPercent = packageDiscountPercent(listSum, discountSum)
			item.MarginAmount = signedDifference(sellSum, costSum)
			item.DisplayOriginalUnitPrice = formatMoney(currencyCode, costSum)
			item.DisplayOriginalTotal = formatMoney(currencyCode, costSum)
			item.DisplayUnitPrice = formatMoney(currencyCode, sellSum)
			item.DisplayTotal = formatMoney(currencyCode, sellSum)
			item.DisplayListUnitPrice = formatMoney(currencyCode, listSum)
			item.DisplayDiscount = formatMoney(currencyCode, discountSum)
			item.DisplayMarginAmount = formatSignedMoney(currencyCode, item.MarginAmount)
		} else {
			if _, lines := splitDescriptionLines(item.Description); len(lines) > 0 {
				numbered := make([]quotation.DescriptionLine, 0, len(lines))
				for i, text := range lines {
					numbered = append(numbered, quotation.DescriptionLine{
						No:   fmt.Sprintf("%d.%d", item.No, i+1),
						Text: text,
					})
				}
				item.DescriptionLines = numbered
			}
		}
		items = append(items, item)
	}

	return items, nil
}

func buildSubItems(parentNo uint32, subs []QuotationSubItemInput, currencyCode string) ([]QuotationSubItem, error) {
	where := fmt.Sprintf("item %d sub-item numbers", parentNo)
	submitted := make([]uint32, len(subs))
	for i := range subs {
		submitted[i] = subs[i].No
	}
	numbers, err := assignIdentityNumbers(where, submitted)
	if err != nil {
		return nil, err
	}
	out := make([]QuotationSubItem, 0, len(subs))
	for i, sub := range subs {
		listUnit := sub.UnitCost
		if sub.MarginEnabled {
			listUnit = applyMarkup(sub.UnitCost, sub.MarginPercent)
		}
		sellUnit := listUnit
		if sub.DiscountEnabled {
			sellUnit = applyDiscount(listUnit, sub.DiscountPercent)
		}
		qty := uint64(sub.Qty)
		item := QuotationSubItem{
			Description:       sub.Description,
			SubNo:             fmt.Sprintf("%d.%d", parentNo, numbers[i]),
			No:                numbers[i],
			UoM:               sub.UoM,
			SubSubItems:       buildSubSubItems(sub.SubSubItems),
			OriginalUnitPrice: sub.UnitCost,
			OriginalTotal:     qty * sub.UnitCost,
			ListUnitPrice:     listUnit,
			UnitPrice:         sellUnit,
			Total:             qty * sellUnit,
			DiscountAmount:    qty * (listUnit - sellUnit),
			Qty:               sub.Qty,
		}
		item.MarginAmount = signedDifference(sellUnit, sub.UnitCost)
		item.DisplayUnitPrice = formatMoney(currencyCode, sellUnit)
		item.DisplayTotal = formatMoney(currencyCode, qty*sellUnit)
		item.DisplayListPrice = formatMoney(currencyCode, listUnit)
		item.DisplayDiscount = formatMoney(currencyCode, qty*(listUnit-sellUnit))
		item.DisplayMarginAmount = formatSignedMoney(currencyCode, item.MarginAmount)
		item.MarginEnabled = sub.MarginEnabled
		item.MarginPercent = sub.MarginPercent
		item.DiscountEnabled = sub.DiscountEnabled
		item.DiscountPercent = sub.DiscountPercent
		out = append(out, item)
	}
	return out, nil
}

func buildSubSubItems(lows []QuotationSubSubItemInput) []QuotationSubSubItem {
	out := make([]QuotationSubSubItem, 0, len(lows))
	for _, low := range lows {
		out = append(out, QuotationSubSubItem{Description: low.Description})
	}
	return out
}

func buildDatesOn(day time.Time, validity uint8) (string, string) {
	date := day.Format("January 02, 2006")
	validUntil := day.AddDate(0, 0, int(validity)).Format("January 02, 2006")

	return date, validUntil
}

func buildDates(validity uint8) (string, string) {
	return buildDatesOn(time.Now(), validity)
}

func buildPrices(items []QuotationItem, discountPercent uint8) (uint64, uint64, uint64) {
	var subTotal uint64
	for _, item := range items {
		subTotal += item.Total
	}

	discountAmount := subTotal * uint64(discountPercent) / 100

	grandTotal := subTotal - discountAmount

	return subTotal, discountAmount, grandTotal
}

func buildPricing(items []QuotationItem, discountPercent uint8, ppnBps, servicesBps uint16) PricingSummary {
	var originalSubtotal uint64
	var marginalizedSubtotal uint64
	var rowDiscountTotal uint64
	for _, item := range items {
		originalSubtotal += item.OriginalTotal
		marginalizedSubtotal += item.Total
		if len(item.SubItems) > 0 {
			for _, sub := range item.SubItems {
				rowDiscountTotal += sub.DiscountAmount
			}
		} else {
			rowDiscountTotal += item.DiscountAmount
		}
	}

	originalDiscount := uint64(0)
	originalGrand := originalSubtotal
	marginalizedDiscount := marginalizedSubtotal * uint64(discountPercent) / 100
	marginalizedGrand := marginalizedSubtotal - marginalizedDiscount
	ppnAmount := calcTax(marginalizedGrand, ppnBps)
	customerGrand := marginalizedGrand + ppnAmount
	servicesTax := calcTax(marginalizedGrand, servicesBps)
	marginalizedGrandAfterTax := marginalizedGrand - servicesTax

	return PricingSummary{
		OriginalSubtotal:          originalSubtotal,
		OriginalDiscount:          originalDiscount,
		OriginalGrand:             originalGrand,
		MarginalizedSubtotal:      marginalizedSubtotal,
		MarginalizedDiscount:      marginalizedDiscount,
		RowDiscountTotal:          rowDiscountTotal,
		MarginalizedGrand:         marginalizedGrand,
		TaxAmount:                 servicesTax,
		MarginalizedGrandAfterTax: marginalizedGrandAfterTax,
		ProfitAmount:              signedDifference(marginalizedGrand, originalGrand),
		NettProfit:                int64(marginalizedGrandAfterTax) - int64(originalGrand),
		PpnAmount:                 ppnAmount,
		CustomerGrandTotal:        customerGrand,
	}
}

func signedDifference(left, right uint64) int64 {
	if left >= right {
		return int64(left - right)
	}
	return -int64(right - left)
}

func buildViews(subTotal, discountAmount, grandTotal uint64, currencyCode string) (string, string, string) {
	return formatMoney(currencyCode, subTotal), formatMoney(currencyCode, discountAmount), formatMoney(currencyCode, grandTotal)
}

func newQuotationItem(desc string, qty uint32, uom string, unitPrice uint64, currencyCode string) QuotationItem {
	total := uint64(qty) * unitPrice
	return QuotationItem{
		Description:              desc,
		DisplayDesc:              formatDescriptionMain(desc),
		UoM:                      uom,
		DisplayOriginalUnitPrice: formatMoney(currencyCode, unitPrice),
		DisplayOriginalTotal:     formatMoney(currencyCode, total),
		DisplayUnitPrice:         formatMoney(currencyCode, unitPrice),
		DisplayTotal:             formatMoney(currencyCode, total),
		DisplayMarginAmount:      formatSignedMoney(currencyCode, 0),
		DisplayListUnitPrice:     formatMoney(currencyCode, unitPrice),
		DisplayDiscount:          formatMoney(currencyCode, 0),
		OriginalUnitPrice:        unitPrice,
		OriginalTotal:            total,
		UnitPrice:                unitPrice,
		Total:                    total,
		ListUnitPrice:            unitPrice,
		ListTotal:                total,
		Qty:                      qty,
	}
}

func priceLine(costUnit uint64, qty uint32, margin uint16, marginOn bool,
	discount uint16, discountOn bool, currencyCode string) QuotationItem {
	sellUnit := costUnit
	if marginOn {
		sellUnit = applyMarkup(costUnit, margin)
	}
	finalUnit := sellUnit
	if discountOn {
		finalUnit = applyDiscount(sellUnit, discount)
	}
	return QuotationItem{
		ListUnitPrice: sellUnit,
		ListTotal:     uint64(qty) * sellUnit,
		UnitPrice:     finalUnit,
		Total:         uint64(qty) * finalUnit,
		DiscountAmount: (uint64(qty) * sellUnit) -
			(uint64(qty) * finalUnit),
		DisplayUnitPrice:     formatMoney(currencyCode, finalUnit),
		DisplayTotal:         formatMoney(currencyCode, uint64(qty)*finalUnit),
		DisplayListUnitPrice: formatMoney(currencyCode, sellUnit),
		DisplayDiscount:      formatMoney(currencyCode, (uint64(qty)*sellUnit)-(uint64(qty)*finalUnit)),
		MarginAmount:         signedDifference(finalUnit, costUnit),
		DisplayMarginAmount:  formatSignedMoney(currencyCode, signedDifference(finalUnit, costUnit)),
		DiscountEnabled:      discountOn,
		DiscountPercent:      discount,
		MarginEnabled:        marginOn,
		MarginPercent:        margin,
	}
}
