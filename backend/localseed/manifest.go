package localseed

import (
	"fmt"
	"strings"
)

const ManifestVersion = 1

const Fictional = "[MOCK]"

type Manifest struct {
	Quotations       []QuotationSpec
	PurchaseOrders   []POSpec
	SyntheticSources []QuotationSpec
}

type QuotationSpec struct {
	Key              string
	Subject          string
	CustomerName     string
	CustomerAddress  string
	RecipientName    string
	RecipientAddress string
	Incoterm         string
	TaxZone          string
	TaxType          string
	ServiceCategory  string
	LeadTimeDays     int16
	LeadTimeWeeks    int16
	LeadTimeMonths   int16
	LeadTimeYears    int16
	PaymentTermDays  int16
	ValidityDays     int16
	CustomerCode     int16
	Revisions        []QuotationRevisionSpec
}

type QuotationRevisionSpec struct {
	Subject         string
	DiscountPercent int16
	Items           []ItemSpec
}

type ItemSpec struct {
	Description     string
	UoM             string
	MarginPercent   int16
	DiscountPercent int16
	Qty             int64
	UnitCost        int64
	ShowSubPrices   bool
	MarginEnabled   bool
	DiscountEnabled bool
	SubItems        []SubItemSpec
}

type SubItemSpec struct {
	Description     string
	UoM             string
	MarginPercent   int16
	DiscountPercent int16
	Qty             int64
	UnitCost        int64
	MarginEnabled   bool
	DiscountEnabled bool
	Details         []string
}

type POSpec struct {
	Key           string
	Label         string
	SourceKey     string
	SourceState   string
	ExpectedState string
	Document      string
	Differences   bool
	Correction    bool
	Confirmation  bool
}

const (
	stateDraft = "draft"
	stateSaved = "saved"

	sourceLive   = "live"
	sourceNever  = "never"
	sourceFormer = "former"

	documentNone  = "none"
	documentText  = "text"
	documentMixed = "mixed"
)

func MockManifest() Manifest {
	return Manifest{
		Quotations: []QuotationSpec{
			{
				Key:              "ftz-goods-finalized-pdf",
				Subject:          Fictional + " FTZ compressed-air package",
				CustomerName:     "PT Contoh Bahari Nusantara (MOCK)",
				CustomerAddress:  "Jalan Fiksi No. 1, Batam, Kepulauan Riau (MOCK ADDRESS)",
				RecipientName:    "Ibu Fiksi Laut",
				RecipientAddress: "Jalan Fiksi No. 1, Batam, Kepulauan Riau (MOCK ADDRESS)",
				Incoterm:         "FOB",
				TaxZone:          "FTZ",
				TaxType:          "Goods",
				PaymentTermDays:  30,
				ValidityDays:     30,
				LeadTimeDays:     14,
				CustomerCode:     90,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:   "Precision air compressor package (MOCK)",
								UoM:           "Lot",
								Qty:           1,
								UnitCost:      185_000_000,
								MarginEnabled: true,
								MarginPercent: 18,
							},
							{
								Description:   "Installation supervision (MOCK)",
								UoM:           "Day",
								Qty:           5,
								UnitCost:      2_750_000,
								MarginEnabled: true,
								MarginPercent: 12,
							},
						},
					},
					{
						Items: []ItemSpec{
							{
								Description:   "Precision air compressor package (MOCK)",
								UoM:           "Lot",
								Qty:           1,
								UnitCost:      185_000_000,
								MarginEnabled: true,
								MarginPercent: 18,
							},
							{
								Description:   "Installation supervision (MOCK)",
								UoM:           "Day",
								Qty:           5,
								UnitCost:      2_750_000,
								MarginEnabled: true,
								MarginPercent: 12,
							},
							{
								Description:   "Commissioning and handover (MOCK)",
								UoM:           "LS",
								Qty:           1,
								UnitCost:      7_500_000,
								MarginEnabled: true,
								MarginPercent: 10,
							},
						},
					},
				},
			},
			{
				Key:              "nonftz-goods-finalized-differences",
				Subject:          Fictional + " Non-FTZ clean-room package with PPN",
				CustomerName:     "PT Contoh Konstruksi Prima (MOCK)",
				CustomerAddress:  "Jalan Rekaan No. 22, Jakarta Utara (MOCK ADDRESS)",
				RecipientName:    "Bapak Fiksi Bangun",
				RecipientAddress: "Jalan Rekaan No. 22, Jakarta Utara (MOCK ADDRESS)",
				Incoterm:         "DAP",
				TaxZone:          "NonFTZ",
				TaxType:          "Goods",
				PaymentTermDays:  45,
				ValidityDays:     30,
				LeadTimeMonths:   1,
				CustomerCode:     91,
				Revisions: []QuotationRevisionSpec{
					{
						DiscountPercent: 0,
						Items: []ItemSpec{
							{
								Description:   "Modular clean-room panel system (MOCK)",
								UoM:           "Lot",
								Qty:           1,
								ShowSubPrices: true,
								SubItems: []SubItemSpec{
									{
										Description:   "Wall panels (MOCK)",
										UoM:           "Pc",
										Qty:           24,
										UnitCost:      1_850_000,
										MarginEnabled: true,
										MarginPercent: 15,
									},
									{
										Description:     "Ceiling grid (MOCK)",
										UoM:             "Set",
										Qty:             12,
										UnitCost:        2_400_000,
										MarginEnabled:   true,
										MarginPercent:   12,
										DiscountEnabled: true,
										DiscountPercent: 5,
									},
									{
										Description:   "Door sets (MOCK)",
										UoM:           "Unit",
										Qty:           4,
										UnitCost:      6_750_000,
										MarginEnabled: true,
										MarginPercent: 20,
									},
								},
							},
							{
								Description:   "Freight and insurance (MOCK)",
								UoM:           "LS",
								Qty:           1,
								UnitCost:      12_000_000,
								MarginEnabled: true,
								MarginPercent: 8,
							},
						},
					},
				},
			},
			{
				Key:              "services-nonconstruction-incomplete-draft",
				Subject:          Fictional + " Non-construction maintenance service",
				CustomerName:     "PT Contoh Layanan Teknik (MOCK)",
				CustomerAddress:  "Jalan Tiruan No. 3, Surabaya (MOCK ADDRESS)",
				RecipientName:    "Ibu Fiksi Rawat",
				RecipientAddress: "Jalan Tiruan No. 3, Surabaya (MOCK ADDRESS)",
				Incoterm:         "DAP",
				TaxZone:          "NonFTZ",
				TaxType:          "Services",
				ServiceCategory:  "NonConstruction",
				PaymentTermDays:  14,
				ValidityDays:     30,
				CustomerCode:     92,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:   "Annual electrical maintenance service (MOCK)",
								UoM:           "Month",
								Qty:           12,
								UnitCost:      4_500_000,
								MarginEnabled: true,
								MarginPercent: 15,
							},
						},
					},
				},
			},
			{
				Key:              "services-construction-draft-differences",
				Subject:          Fictional + " Construction service with a row discount",
				CustomerName:     "PT Contoh Mekanikal Utama (MOCK)",
				CustomerAddress:  "Jalan Khayalan No. 8, Bekasi (MOCK ADDRESS)",
				RecipientName:    "Bapak Fiksi Pasang",
				RecipientAddress: "Jalan Khayalan No. 8, Bekasi (MOCK ADDRESS)",
				Incoterm:         "FOB",
				TaxZone:          "NonFTZ",
				TaxType:          "Services",
				ServiceCategory:  "Construction",
				PaymentTermDays:  30,
				ValidityDays:     45,
				LeadTimeWeeks:    2,
				CustomerCode:     93,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:     "Structural steel erection (MOCK)",
								UoM:             "Ton",
								Qty:             18,
								UnitCost:        9_800_000,
								MarginEnabled:   true,
								MarginPercent:   18,
								DiscountEnabled: true,
								DiscountPercent: 10,
							},
							{
								Description:   "Site safety supervision (MOCK)",
								UoM:           "Month",
								Qty:           3,
								UnitCost:      5_200_000,
								MarginEnabled: true,
								MarginPercent: 10,
							},
						},
					},
				},
			},
			{
				Key:              "nonftz-subitems-no-pdf-correction",
				Subject:          Fictional + " Non-FTZ laboratory package, no customer PDF",
				CustomerName:     "PT Contoh Niaga Sentosa (MOCK)",
				CustomerAddress:  "Jalan Fiktif No. 17, Bandung (MOCK ADDRESS)",
				RecipientName:    "Ibu Fiksi Laboratorium",
				RecipientAddress: "Jalan Fiktif No. 17, Bandung (MOCK ADDRESS)",
				Incoterm:         "CIF",
				TaxZone:          "NonFTZ",
				TaxType:          "Goods",
				PaymentTermDays:  60,
				ValidityDays:     30,
				LeadTimeWeeks:    6,
				CustomerCode:     94,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:   "Laboratory fume-hood package (MOCK)",
								UoM:           "Lot",
								Qty:           1,
								ShowSubPrices: true,
								SubItems: []SubItemSpec{
									{
										Description:   "Fume hood body (MOCK)",
										UoM:           "Unit",
										Qty:           6,
										UnitCost:      14_500_000,
										MarginEnabled: true,
										MarginPercent: 16,
									},
									{
										Description:   "Ducting and scrubber (MOCK)",
										UoM:           "LS",
										Qty:           1,
										UnitCost:      22_000_000,
										MarginEnabled: true,
										MarginPercent: 14,
									},
								},
							},
							{
								Description:   "Calibration kit (MOCK)",
								UoM:           "Set",
								Qty:           2,
								UnitCost:      3_250_000,
								MarginEnabled: true,
								MarginPercent: 20,
							},
						},
					},
					{
						Items: []ItemSpec{
							{
								Description:   "Laboratory fume-hood package (MOCK)",
								UoM:           "Lot",
								Qty:           1,
								ShowSubPrices: true,
								SubItems: []SubItemSpec{
									{
										Description:   "Fume hood body (MOCK)",
										UoM:           "Unit",
										Qty:           6,
										UnitCost:      14_500_000,
										MarginEnabled: true,
										MarginPercent: 16,
									},
									{
										Description:   "Ducting and scrubber (MOCK)",
										UoM:           "LS",
										Qty:           1,
										UnitCost:      22_000_000,
										MarginEnabled: true,
										MarginPercent: 14,
									},
								},
							},
							{
								Description:   "Calibration kit (MOCK)",
								UoM:           "Set",
								Qty:           3,
								UnitCost:      3_250_000,
								MarginEnabled: true,
								MarginPercent: 18,
							},
						},
					},
				},
			},
			{
				Key:              "ftz-goods-available",
				Subject:          Fictional + " FTZ container spreader, available for linking",
				CustomerName:     "PT Contoh Tersedia Jaya (MOCK)",
				CustomerAddress:  "Jalan Contoh No. 5, Medan (MOCK ADDRESS)",
				RecipientName:    "Bapak Fiksi Tersedia",
				RecipientAddress: "Jalan Contoh No. 5, Medan (MOCK ADDRESS)",
				Incoterm:         "FOB",
				TaxZone:          "FTZ",
				TaxType:          "Goods",
				PaymentTermDays:  30,
				ValidityDays:     30,
				CustomerCode:     95,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:   "Container handling spreader (MOCK)",
								UoM:           "Unit",
								Qty:           2,
								UnitCost:      48_000_000,
								MarginEnabled: true,
								MarginPercent: 15,
							},
						},
					},
					{
						Items: []ItemSpec{
							{
								Description:   "Container handling spreader (MOCK)",
								UoM:           "Unit",
								Qty:           3,
								UnitCost:      48_000_000,
								MarginEnabled: true,
								MarginPercent: 15,
							},
						},
					},
				},
			},
		},
		PurchaseOrders: []POSpec{
			{
				Key:           "po-linked-incomplete-draft",
				Label:         "Linked incomplete draft",
				SourceKey:     "services-nonconstruction-incomplete-draft",
				SourceState:   sourceLive,
				ExpectedState: stateDraft,
				Document:      documentNone,
			},
			{
				Key:           "po-linked-draft-differences",
				Label:         "Linked draft with deliberate differences",
				SourceKey:     "services-construction-draft-differences",
				SourceState:   sourceLive,
				ExpectedState: stateDraft,
				Document:      documentNone,
				Differences:   true,
			},
			{
				Key:           "po-finalized-pdf",
				Label:         "Matching finalized PO with a synthetic PDF",
				SourceKey:     "ftz-goods-finalized-pdf",
				SourceState:   sourceLive,
				ExpectedState: stateSaved,
				Document:      documentText,
			},
			{
				Key:           "po-finalized-differences-adjustment",
				Label:         "Finalized with accepted differences",
				SourceKey:     "nonftz-goods-finalized-differences",
				SourceState:   sourceLive,
				ExpectedState: stateSaved,
				Document:      documentNone,
				Differences:   true,
			},
			{
				Key:           "po-finalized-no-pdf-confirmation-correction",
				Label:         "Finalized without a PDF, with confirmation number and correction history",
				SourceKey:     "nonftz-subitems-no-pdf-correction",
				SourceState:   sourceLive,
				ExpectedState: stateSaved,
				Document:      documentNone,
				Confirmation:  true,
				Correction:    true,
			},
			{
				Key:           "po-never-linked-mixed-pdf",
				Label:         "Never-linked Source missing draft with a mixed manual/scanned PDF",
				SourceState:   sourceNever,
				ExpectedState: stateDraft,
				Document:      documentMixed,
			},
			{
				Key:           "po-former-linked-draft",
				Label:         "Formerly-linked Source missing draft",
				SourceKey:     "synthetic-former-draft-source",
				SourceState:   sourceFormer,
				ExpectedState: stateDraft,
				Document:      documentNone,
			},
			{
				Key:           "po-former-linked-finalized",
				Label:         "Formerly-linked Source missing finalized PO ready for source repair",
				SourceKey:     "synthetic-former-finalized-source",
				SourceState:   sourceFormer,
				ExpectedState: stateSaved,
				Document:      documentText,
			},
		},
		SyntheticSources: []QuotationSpec{
			{
				Key:              "synthetic-former-draft-source",
				Subject:          Fictional + " synthetic source for the former-source draft",
				CustomerName:     "PT Contoh Konstruksi Prima (MOCK)",
				CustomerAddress:  "Jalan Rekaan No. 22, Jakarta Utara (MOCK ADDRESS)",
				RecipientName:    "Bapak Fiksi Sumber",
				RecipientAddress: "Jalan Rekaan No. 22, Jakarta Utara (MOCK ADDRESS)",
				Incoterm:         "DAP",
				TaxZone:          "NonFTZ",
				TaxType:          "Goods",
				PaymentTermDays:  30,
				ValidityDays:     30,
				CustomerCode:     91,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:   "Synthetic former source line (MOCK)",
								UoM:           "Lot",
								Qty:           1,
								UnitCost:      10_000_000,
								MarginEnabled: true,
								MarginPercent: 10,
							},
						},
					},
				},
			},
			{
				Key:              "synthetic-former-finalized-source",
				Subject:          Fictional + " synthetic source for the former-source finalized PO",
				CustomerName:     "PT Contoh Layanan Teknik (MOCK)",
				CustomerAddress:  "Jalan Tiruan No. 3, Surabaya (MOCK ADDRESS)",
				RecipientName:    "Ibu Fiksi Sumber",
				RecipientAddress: "Jalan Tiruan No. 3, Surabaya (MOCK ADDRESS)",
				Incoterm:         "DAP",
				TaxZone:          "NonFTZ",
				TaxType:          "Services",
				ServiceCategory:  "NonConstruction",
				PaymentTermDays:  30,
				ValidityDays:     30,
				CustomerCode:     92,
				Revisions: []QuotationRevisionSpec{
					{
						Items: []ItemSpec{
							{
								Description:   "Synthetic former service source line (MOCK)",
								UoM:           "LS",
								Qty:           1,
								UnitCost:      8_000_000,
								MarginEnabled: true,
								MarginPercent: 10,
							},
						},
					},
				},
			},
		},
	}
}

type Coverage struct {
	FTZGoods                bool
	NonFTZGoodsWithPPN      bool
	ServicesNonConstruction bool
	ServicesConstruction    bool
	RowDiscount             bool
	SubItems                bool
	MultipleRevisions       bool
}

func (m Manifest) Coverage() Coverage {
	var coverage Coverage
	for _, quotation := range m.Quotations {
		if quotation.TaxZone == "FTZ" && quotation.TaxType == "Goods" {
			coverage.FTZGoods = true
		}
		if quotation.TaxZone == "NonFTZ" && quotation.TaxType == "Goods" {
			coverage.NonFTZGoodsWithPPN = true
		}
		if quotation.TaxType == "Services" && quotation.ServiceCategory == "NonConstruction" {
			coverage.ServicesNonConstruction = true
		}
		if quotation.TaxType == "Services" && quotation.ServiceCategory == "Construction" {
			coverage.ServicesConstruction = true
		}
		if len(quotation.Revisions) > 1 {
			coverage.MultipleRevisions = true
		}
		for _, revision := range quotation.Revisions {
			for _, item := range revision.Items {
				if len(item.SubItems) > 0 {
					coverage.SubItems = true
				}
				if item.DiscountEnabled {
					coverage.RowDiscount = true
				}
			}
		}
	}
	return coverage
}

func (m Manifest) OccupiedQuotations() (occupied, available int) {
	used := make(map[string]bool)
	for _, order := range m.PurchaseOrders {
		if order.SourceState == sourceLive {
			used[order.SourceKey] = true
		}
	}
	for _, quotation := range m.Quotations {
		if used[quotation.Key] {
			occupied++
		} else {
			available++
		}
	}
	return occupied, available
}

func (m Manifest) Validate() error {
	if len(m.Quotations) != 6 {
		return fmt.Errorf("manifest has %d live Quotations; want exactly 6", len(m.Quotations))
	}
	if len(m.PurchaseOrders) != 8 {
		return fmt.Errorf("manifest has %d Purchase Orders; want exactly 8", len(m.PurchaseOrders))
	}
	if len(m.SyntheticSources) != 2 {
		return fmt.Errorf("manifest has %d synthetic sources; want exactly 2", len(m.SyntheticSources))
	}
	keys := make(map[string]bool)
	for _, quotation := range append(append([]QuotationSpec{}, m.Quotations...), m.SyntheticSources...) {
		if quotation.Key == "" {
			return fmt.Errorf("a quotation fixture has no key")
		}
		if keys[quotation.Key] {
			return fmt.Errorf("duplicate fixture key %q", quotation.Key)
		}
		keys[quotation.Key] = true
		if !strings.Contains(quotation.Subject, Fictional) || !strings.Contains(quotation.CustomerName, "(MOCK)") {
			return fmt.Errorf("quotation %q is not clearly marked fictional", quotation.Key)
		}
		if len(quotation.Revisions) == 0 {
			return fmt.Errorf("quotation %q has no revisions", quotation.Key)
		}
		for index, revision := range quotation.Revisions {
			if len(revision.Items) == 0 {
				return fmt.Errorf("quotation %q revision %d has no items", quotation.Key, index)
			}
		}
	}
	liveSources := make(map[string]bool)
	for _, quotation := range m.Quotations {
		liveSources[quotation.Key] = true
	}
	customerNames := make(map[int16]string)
	for _, quotation := range append(append([]QuotationSpec{}, m.Quotations...), m.SyntheticSources...) {
		if existing, seen := customerNames[quotation.CustomerCode]; seen && existing != quotation.CustomerName {
			return fmt.Errorf("customer code %d is used for both %q and %q", quotation.CustomerCode, existing, quotation.CustomerName)
		}
		customerNames[quotation.CustomerCode] = quotation.CustomerName
	}
	for _, order := range m.PurchaseOrders {
		if order.Key == "" || order.Label == "" {
			return fmt.Errorf("a purchase order fixture has no key or label")
		}
		switch order.SourceState {
		case sourceLive:
			if !liveSources[order.SourceKey] {
				return fmt.Errorf("purchase order %q names unknown live source %q", order.Key, order.SourceKey)
			}
		case sourceFormer:
			if !keys[order.SourceKey] {
				return fmt.Errorf("purchase order %q names unknown former source %q", order.Key, order.SourceKey)
			}
			if liveSources[order.SourceKey] {
				return fmt.Errorf("purchase order %q says former but %q is live", order.Key, order.SourceKey)
			}
		case sourceNever:
			if order.SourceKey != "" {
				return fmt.Errorf("purchase order %q is never-linked but names a source", order.Key)
			}
		default:
			return fmt.Errorf("purchase order %q has unknown source state %q", order.Key, order.SourceState)
		}
		if order.ExpectedState != stateDraft && order.ExpectedState != stateSaved {
			return fmt.Errorf("purchase order %q has unknown state %q", order.Key, order.ExpectedState)
		}
		if order.SourceState == sourceNever && order.ExpectedState == stateSaved {
			return fmt.Errorf("purchase order %q would be a finalized record with no source", order.Key)
		}
	}
	occupied, available := m.OccupiedQuotations()
	if occupied != 5 || available != 1 {
		return fmt.Errorf("manifest occupies %d quotations and leaves %d; want 5 and 1", occupied, available)
	}
	coverage := m.Coverage()
	if !coverage.FTZGoods || !coverage.NonFTZGoodsWithPPN ||
		!coverage.ServicesNonConstruction || !coverage.ServicesConstruction ||
		!coverage.RowDiscount ||
		!coverage.SubItems || !coverage.MultipleRevisions {
		return fmt.Errorf("manifest coverage is incomplete: %+v", coverage)
	}
	return nil
}
