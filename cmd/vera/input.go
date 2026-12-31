package main

import (
	"encoding/json"
	"fmt"
	"strings"

	"vera-app/backend"
)

type InputDoc struct {
	CustomerCode    int    `json:"customerCode"`
	Subject         string `json:"subject"`
	RecipientName   string `json:"recipientName,omitempty"`
	Note            string `json:"note,omitempty"`
	Incoterm        string `json:"incoterm,omitempty"`
	Validity        int    `json:"validityDays,omitempty"`
	PaymentTerm     int    `json:"paymentTermDays,omitempty"`
	LeadTimeYears   int    `json:"leadTimeYears,omitempty"`
	LeadTimeMonths  int    `json:"leadTimeMonths,omitempty"`
	LeadTimeWeeks   int    `json:"leadTimeWeeks,omitempty"`
	LeadTimeDays    int    `json:"leadTimeDays,omitempty"`
	TaxZone         string `json:"taxZone,omitempty"`
	TaxType         string `json:"taxType,omitempty"`
	ServiceCategory string `json:"serviceCategory,omitempty"`

	DiscountPercent int `json:"discountPercent,omitempty"`

	Items []InputItem `json:"items"`
}

type InputItem struct {
	Description string `json:"description"`
	UoM         string `json:"uom"`
	Qty         int    `json:"qty"`
	UnitCost    int64  `json:"unitCost"`

	MarginEnabled   bool `json:"marginEnabled,omitempty"`
	MarginPercent   int  `json:"marginPercent,omitempty"`
	DiscountEnabled bool `json:"discountEnabled,omitempty"`
	DiscountPercent int  `json:"discountPercent,omitempty"`

	SubItems []InputSubItem `json:"subItems,omitempty"`

	ShowSubPrices bool `json:"showSubPrices,omitempty"`

	Details []string `json:"details,omitempty"`
}

type InputSubItem struct {
	Description string `json:"description"`
	UoM         string `json:"uom"`
	Qty         int    `json:"qty"`
	UnitCost    int64  `json:"unitCost"`

	MarginEnabled   bool `json:"marginEnabled,omitempty"`
	MarginPercent   int  `json:"marginPercent,omitempty"`
	DiscountEnabled bool `json:"discountEnabled,omitempty"`
	DiscountPercent int  `json:"discountPercent,omitempty"`

	Details []string `json:"details,omitempty"`
}

func LoadInputDoc(path string) (*InputDoc, error) {
	raw, err := readInputFile(path)
	if err != nil {
		return nil, err
	}
	decoder := json.NewDecoder(strings.NewReader(string(raw)))
	decoder.DisallowUnknownFields()
	var doc InputDoc
	if err := decoder.Decode(&doc); err != nil {
		return nil, fmt.Errorf("read the input file: %w", err)
	}

	if doc.CustomerCode == 0 {
		return nil, fmt.Errorf(`"customerCode" is required; run 'vera clients list' for the codes`)
	}
	if doc.CustomerCode < 1 || doc.CustomerCode > 99 {
		return nil, fmt.Errorf(`"customerCode" must be between 1 and 99, got %d`, doc.CustomerCode)
	}
	for _, unit := range []struct {
		name  string
		value int
	}{
		{"leadTimeYears", doc.LeadTimeYears},
		{"leadTimeMonths", doc.LeadTimeMonths},
		{"leadTimeWeeks", doc.LeadTimeWeeks},
		{"leadTimeDays", doc.LeadTimeDays},
	} {
		if unit.value < 0 || unit.value > 255 {
			return nil, fmt.Errorf(`%q must be between 0 and 255, got %d`, unit.name, unit.value)
		}
	}
	if len(doc.Items) == 0 {
		return nil, fmt.Errorf(`"items" is empty; a quotation needs at least one line`)
	}
	for i, item := range doc.Items {
		where := fmt.Sprintf("items[%d]", i)
		if strings.TrimSpace(item.Description) == "" {
			return nil, fmt.Errorf(`%s."description" is required`, where)
		}
		if item.Qty == 0 && len(item.SubItems) == 0 {
			return nil, fmt.Errorf(`%s."qty" must be greater than zero`, where)
		}
		if strings.TrimSpace(item.UoM) == "" && len(item.SubItems) == 0 {
			return nil, fmt.Errorf(`%s."uom" is required`, where)
		}
		for j, sub := range item.SubItems {
			subWhere := fmt.Sprintf("%s.subItems[%d]", where, j)
			if strings.TrimSpace(sub.Description) == "" {
				return nil, fmt.Errorf(`%s."description" is required`, subWhere)
			}
			if sub.Qty == 0 {
				return nil, fmt.Errorf(`%s."qty" must be greater than zero`, subWhere)
			}
			if strings.TrimSpace(sub.UoM) == "" {
				return nil, fmt.Errorf(`%s."uom" is required`, subWhere)
			}
		}
	}
	return &doc, nil
}

func (d *InputDoc) toQuotationInput() (backend.QuotationInput, error) {
	input := backend.QuotationInput{
		CustomerID:      uint8(d.CustomerCode),
		Subject:         d.Subject,
		RecipientName:   d.RecipientName,
		Note:            d.Note,
		Incoterm:        defaultString(d.Incoterm, "EXW"),
		Validity:        uint8(defaultInt(d.Validity, 30)),
		PaymentTerm:     uint8(defaultInt(d.PaymentTerm, 90)),
		LeadTimeYears:   uint8(d.LeadTimeYears),
		LeadTimeMonths:  uint8(d.LeadTimeMonths),
		LeadTimeWeeks:   uint8(d.LeadTimeWeeks),
		LeadTimeDays:    uint8(d.LeadTimeDays),
		TaxZone:         defaultString(d.TaxZone, backend.TaxZoneFTZ),
		TaxType:         defaultString(d.TaxType, backend.TaxTypeGoods),
		ServiceCategory: d.ServiceCategory,
		DiscountPercent: uint8(d.DiscountPercent),
	}

	if input.TaxType != backend.TaxTypeServices {
		input.ServiceCategory = ""
	}

	for i, item := range d.Items {
		converted := backend.QuotationItemInput{
			Description:     item.Description,
			UoM:             item.UoM,
			Qty:             uint32(item.Qty),
			UnitPrice:       uint64(item.UnitCost),
			MarginEnabled:   item.MarginEnabled,
			MarginPercent:   uint16(item.MarginPercent),
			DiscountEnabled: item.DiscountEnabled,
			DiscountPercent: uint16(item.DiscountPercent),
			ShowSubPrices:   item.ShowSubPrices,
		}
		if len(item.SubItems) > 0 {
			converted.Qty = 1
			converted.UoM = "Lot"
			converted.UnitPrice = 0
			converted.MarginEnabled = false
			converted.MarginPercent = 0
			converted.DiscountEnabled = false
			converted.DiscountPercent = 0
			for _, sub := range item.SubItems {
				converted.SubItems = append(converted.SubItems, backend.QuotationSubItemInput{
					Description:     sub.Description,
					UoM:             sub.UoM,
					Qty:             uint32(sub.Qty),
					UnitCost:        uint64(sub.UnitCost),
					MarginEnabled:   sub.MarginEnabled,
					MarginPercent:   uint16(sub.MarginPercent),
					DiscountEnabled: sub.DiscountEnabled,
					DiscountPercent: uint16(sub.DiscountPercent),
					SubSubItems:     subSubItems(sub.Details),
				})
			}
		} else if len(item.Details) > 0 {
			return backend.QuotationInput{}, fmt.Errorf(
				`%s."details" needs "subItems": scope lines print under a priced part. Split the line into subItems, or drop the details.`,
				itemWhere(i))
		}
		input.Items = append(input.Items, converted)
	}
	return input, nil
}

func itemWhere(index int) string {
	return fmt.Sprintf("items[%d]", index)
}

func subSubItems(details []string) []backend.QuotationSubSubItemInput {
	var out []backend.QuotationSubSubItemInput
	for _, detail := range details {
		if strings.TrimSpace(detail) == "" {
			continue
		}
		out = append(out, backend.QuotationSubSubItemInput{Description: detail})
	}
	return out
}

func defaultString(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func defaultInt(value, fallback int) int {
	if value == 0 {
		return fallback
	}
	return value
}
