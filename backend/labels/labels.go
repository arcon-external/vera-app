package labels

import (
	"fmt"
	"strconv"
	"strings"
)

type LabelKey string

const (
	LabelDocTitle          LabelKey = "docTitle"
	LabelRecipientHeading  LabelKey = "recipientHeading"
	LabelTermsHeading      LabelKey = "termsHeading"
	LabelMetaQuotationNo   LabelKey = "metaQuotationNo"
	LabelMetaIssueDate     LabelKey = "metaIssueDate"
	LabelMetaValidUntil    LabelKey = "metaValidUntil"
	LabelMetaRevision      LabelKey = "metaRevision"
	LabelSubject           LabelKey = "subject"
	LabelNote              LabelKey = "note"
	LabelColumnNo          LabelKey = "columnNo"
	LabelColumnDescription LabelKey = "columnDescription"
	LabelColumnQty         LabelKey = "columnQty"
	LabelColumnUoM         LabelKey = "columnUoM"
	LabelColumnUnitPrice   LabelKey = "columnUnitPrice"
	LabelColumnAfterDisc   LabelKey = "columnAfterDisc"
	LabelColumnTotal       LabelKey = "columnTotal"
	LabelTotalSubTotal     LabelKey = "totalSubTotal"
	LabelTotalDiscount     LabelKey = "totalDiscount"
	LabelTotalPpn          LabelKey = "totalPpn"
	LabelTotalGrandTotal   LabelKey = "totalGrandTotal"
	LabelClosing           LabelKey = "closing"
	LabelVerifyScan        LabelKey = "verifyScan"
	LabelVerifyCode        LabelKey = "verifyCode"
	LabelTermsPayment      LabelKey = "termsPayment"
	LabelTermsValidity     LabelKey = "termsValidity"
	LabelTermsLeadTime     LabelKey = "termsLeadTime"
	LabelTermsIncoterm     LabelKey = "termsIncoterm"
)

type LabelDefault struct {
	Key     LabelKey
	Default string
	MaxLen  int
	Terms   bool
}

var declarations = []LabelDefault{
	{Key: LabelDocTitle, Default: "QUOTATION", MaxLen: 24},
	{Key: LabelRecipientHeading, Default: "Quotation to", MaxLen: 60},
	{Key: LabelTermsHeading, Default: "Terms and Conditions", MaxLen: 60},
	{Key: LabelMetaQuotationNo, Default: "Quotation No.", MaxLen: 20},
	{Key: LabelMetaIssueDate, Default: "Issue Date", MaxLen: 20},
	{Key: LabelMetaValidUntil, Default: "Valid Until", MaxLen: 20},
	{Key: LabelMetaRevision, Default: "Revision", MaxLen: 20},
	{Key: LabelSubject, Default: "Subject", MaxLen: 30},
	{Key: LabelNote, Default: "Note", MaxLen: 40},
	{Key: LabelColumnNo, Default: "No.", MaxLen: 20},
	{Key: LabelColumnDescription, Default: "Description", MaxLen: 20},
	{Key: LabelColumnQty, Default: "Qty.", MaxLen: 20},
	{Key: LabelColumnUoM, Default: "UoM", MaxLen: 20},
	{Key: LabelColumnUnitPrice, Default: "Unit Price", MaxLen: 20},
	{Key: LabelColumnAfterDisc, Default: "After Disc.", MaxLen: 20},
	{Key: LabelColumnTotal, Default: "Total", MaxLen: 20},
	{Key: LabelTotalSubTotal, Default: "Sub Total", MaxLen: 60},
	{Key: LabelTotalDiscount, Default: "Discount", MaxLen: 60},
	{Key: LabelTotalPpn, Default: "PPN 11%", MaxLen: 60},
	{Key: LabelTotalGrandTotal, Default: "Grand Total", MaxLen: 60},
	{Key: LabelClosing, Default: "We will be happy to supply information that you may need and trust " +
		"that you call on us to fill your order, which will receive our prompt " +
		"and careful attention.", MaxLen: 300},
	{Key: LabelVerifyScan, Default: "Scan to verify this quotation", MaxLen: 60},
	{Key: LabelVerifyCode, Default: "or enter code", MaxLen: 60},
	{Key: LabelTermsPayment, Default: "1. Payment terms agreed for this quotation is {payment} days.",
		MaxLen: 300, Terms: true},
	{Key: LabelTermsValidity, Default: "2. This quotation is valid for {validity} days.",
		MaxLen: 300, Terms: true},
	{Key: LabelTermsLeadTime, Default: "3. Lead time is {leadtime}.",
		MaxLen: 300, Terms: true},
	{Key: LabelTermsIncoterm, Default: "4. Incoterms: {incoterm}",
		MaxLen: 300, Terms: true},
}

func LabelDefaults() []LabelDefault {
	out := make([]LabelDefault, len(declarations))
	copy(out, declarations)
	return out
}

func Declaration(key LabelKey) (LabelDefault, bool) {
	for _, def := range declarations {
		if def.Key == key {
			return def, true
		}
	}
	return LabelDefault{}, false
}

func Known(key LabelKey) bool {
	_, ok := Declaration(key)
	return ok
}

type DocumentLabels struct {
	DocTitle          string
	RecipientHeading  string
	TermsHeading      string
	MetaQuotationNo   string
	MetaIssueDate     string
	MetaValidUntil    string
	MetaRevision      string
	Subject           string
	Note              string
	ColumnNo          string
	ColumnDescription string
	ColumnQty         string
	ColumnUoM         string
	ColumnUnitPrice   string
	ColumnAfterDisc   string
	ColumnTotal       string
	TotalSubTotal     string
	TotalDiscount     string
	TotalPpn          string
	TotalGrandTotal   string
	Closing           string
	VerifyScan        string
	VerifyCode        string
	TermsPayment      string
	TermsValidity     string
	TermsLeadTime     string
	TermsIncoterm     string
}

func DefaultLabels() DocumentLabels {
	d := DocumentLabels{}
	for _, def := range declarations {
		d.Set(def.Key, def.Default)
	}
	return d
}

func (d DocumentLabels) Get(key LabelKey) string {
	switch key {
	case LabelDocTitle:
		return d.DocTitle
	case LabelRecipientHeading:
		return d.RecipientHeading
	case LabelTermsHeading:
		return d.TermsHeading
	case LabelMetaQuotationNo:
		return d.MetaQuotationNo
	case LabelMetaIssueDate:
		return d.MetaIssueDate
	case LabelMetaValidUntil:
		return d.MetaValidUntil
	case LabelMetaRevision:
		return d.MetaRevision
	case LabelSubject:
		return d.Subject
	case LabelNote:
		return d.Note
	case LabelColumnNo:
		return d.ColumnNo
	case LabelColumnDescription:
		return d.ColumnDescription
	case LabelColumnQty:
		return d.ColumnQty
	case LabelColumnUoM:
		return d.ColumnUoM
	case LabelColumnUnitPrice:
		return d.ColumnUnitPrice
	case LabelColumnAfterDisc:
		return d.ColumnAfterDisc
	case LabelColumnTotal:
		return d.ColumnTotal
	case LabelTotalSubTotal:
		return d.TotalSubTotal
	case LabelTotalDiscount:
		return d.TotalDiscount
	case LabelTotalPpn:
		return d.TotalPpn
	case LabelTotalGrandTotal:
		return d.TotalGrandTotal
	case LabelClosing:
		return d.Closing
	case LabelVerifyScan:
		return d.VerifyScan
	case LabelVerifyCode:
		return d.VerifyCode
	case LabelTermsPayment:
		return d.TermsPayment
	case LabelTermsValidity:
		return d.TermsValidity
	case LabelTermsLeadTime:
		return d.TermsLeadTime
	case LabelTermsIncoterm:
		return d.TermsIncoterm
	}
	return ""
}

func (d *DocumentLabels) Set(key LabelKey, value string) bool {
	switch key {
	case LabelDocTitle:
		d.DocTitle = value
	case LabelRecipientHeading:
		d.RecipientHeading = value
	case LabelTermsHeading:
		d.TermsHeading = value
	case LabelMetaQuotationNo:
		d.MetaQuotationNo = value
	case LabelMetaIssueDate:
		d.MetaIssueDate = value
	case LabelMetaValidUntil:
		d.MetaValidUntil = value
	case LabelMetaRevision:
		d.MetaRevision = value
	case LabelSubject:
		d.Subject = value
	case LabelNote:
		d.Note = value
	case LabelColumnNo:
		d.ColumnNo = value
	case LabelColumnDescription:
		d.ColumnDescription = value
	case LabelColumnQty:
		d.ColumnQty = value
	case LabelColumnUoM:
		d.ColumnUoM = value
	case LabelColumnUnitPrice:
		d.ColumnUnitPrice = value
	case LabelColumnAfterDisc:
		d.ColumnAfterDisc = value
	case LabelColumnTotal:
		d.ColumnTotal = value
	case LabelTotalSubTotal:
		d.TotalSubTotal = value
	case LabelTotalDiscount:
		d.TotalDiscount = value
	case LabelTotalPpn:
		d.TotalPpn = value
	case LabelTotalGrandTotal:
		d.TotalGrandTotal = value
	case LabelClosing:
		d.Closing = value
	case LabelVerifyScan:
		d.VerifyScan = value
	case LabelVerifyCode:
		d.VerifyCode = value
	case LabelTermsPayment:
		d.TermsPayment = value
	case LabelTermsValidity:
		d.TermsValidity = value
	case LabelTermsLeadTime:
		d.TermsLeadTime = value
	case LabelTermsIncoterm:
		d.TermsIncoterm = value
	default:
		return false
	}
	return true
}

func (d DocumentLabels) WithDefaults() DocumentLabels {
	out := d
	for _, def := range declarations {
		if strings.TrimSpace(out.Get(def.Key)) == "" {
			out.Set(def.Key, def.Default)
		}
	}
	return out
}

func ResolveOverrides(overrides map[string]string) DocumentLabels {
	d := DefaultLabels()
	for key, value := range overrides {
		k := LabelKey(key)
		value = strings.TrimSpace(value)
		if value == "" || !Known(k) {
			continue
		}
		d.Set(k, value)
	}
	return d
}

type TermsValues struct {
	PaymentTerm uint8
	Validity    uint8
	LeadTime    string
	Incoterm    string
}

func (d DocumentLabels) Terms(v TermsValues) []string {
	sub := strings.NewReplacer(
		"{payment}", strconv.Itoa(int(v.PaymentTerm)),
		"{validity}", strconv.Itoa(int(v.Validity)),
		"{leadtime}", v.LeadTime,
		"{incoterm}", v.Incoterm,
	)
	return []string{
		sub.Replace(d.TermsPayment),
		sub.Replace(d.TermsValidity),
		sub.Replace(d.TermsLeadTime),
		sub.Replace(d.TermsIncoterm),
	}
}

type CompanyLabel struct {
	Key   string
	Value string
}

func CheckOverrides(rows []CompanyLabel) error {
	seen := make(map[string]bool, len(rows))
	for _, row := range rows {
		key := LabelKey(strings.TrimSpace(row.Key))
		def, ok := Declaration(key)
		if !ok {
			return fmt.Errorf("label %q is not an editable quotation label", row.Key)
		}
		if seen[string(key)] {
			return fmt.Errorf("label %q appears twice", row.Key)
		}
		seen[string(key)] = true
		if err := ValidateOverride(def, row.Value); err != nil {
			return err
		}
	}
	return nil
}

func ValidateOverride(def LabelDefault, value string) error {
	if len(value) > def.MaxLen {
		return fmt.Errorf("label %q is over %d characters", def.Key, def.MaxLen)
	}
	if strings.ContainsAny(value, "<>") {
		return fmt.Errorf("label %q may not contain \"<\" or \">\": it is printed as plain text", def.Key)
	}
	if strings.Contains(value, "{{") {
		return fmt.Errorf("label %q may not contain \"{{\": it is printed as plain text", def.Key)
	}
	for _, r := range value {
		if r < 0x20 || r == 0x7f {
			return fmt.Errorf("label %q may not contain control characters: it prints on one line", def.Key)
		}
	}
	if def.Terms {
		if err := checkPlaceholders(def.Key, value); err != nil {
			return err
		}
	}
	return nil
}

var placeholderTokens = []string{"{payment}", "{validity}", "{leadtime}", "{incoterm}"}

func checkPlaceholders(key LabelKey, value string) error {
	var kept strings.Builder
	for i := 0; i < len(value); {
		if value[i] != '{' {
			kept.WriteByte(value[i])
			i++
			continue
		}
		end := strings.IndexByte(value[i:], '}')
		if end < 0 {
			return fmt.Errorf("label %q has an unclosed placeholder: use one of %s",
				key, strings.Join(placeholderTokens, ", "))
		}
		token := value[i : i+end+1]
		if !isPlaceholderToken(token) {
			return fmt.Errorf("label %q uses the unknown placeholder %s: use one of %s",
				key, token, strings.Join(placeholderTokens, ", "))
		}
		i += end + 1
	}
	if strings.ContainsAny(kept.String(), "{}") {
		return fmt.Errorf("label %q has a stray \"{\" or \"}\": use one of %s",
			key, strings.Join(placeholderTokens, ", "))
	}
	return nil
}

func isPlaceholderToken(token string) bool {
	for _, allowed := range placeholderTokens {
		if token == allowed {
			return true
		}
	}
	return false
}
