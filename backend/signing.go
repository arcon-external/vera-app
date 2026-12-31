package backend

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"strings"

	"vera-app/backend/currency"
)

const CanonicalPrefix = "VERA1:QUOTE"

type SignableRevision struct {
	IssuerName       string
	RecipientName    string
	RecipientCompany string
	RecipientAddress string
	Subject          string
	Incoterm         string
	QuoteNumber      string
	Currency         string
	Note             string
	Items            []SignableItem
	Subtotal         int64
	DiscountAmount   int64
	PpnAmount        int64
	GrandTotal       int64
	LeadTimeDays     int16
	LeadTimeYears    int16
	LeadTimeMonths   int16
	LeadTimeWeeks    int16
	DiscountPercent  int16
	PaymentTermDays  int16
	ValidityDays     int16
	RevisionNumber   int16
}

type SignableItem struct {
	Description     string
	UoM             string
	Qty             int64
	UnitPrice       int64
	Total           int64
	DiscountPercent int16
	Subs            []SignableSub
}

type SignableSub struct {
	Description     string
	UoM             string
	Qty             int64
	UnitPrice       int64
	Total           int64
	DiscountPercent int16
	Details         []string
}

func CanonicalRevision(revision SignableRevision) []byte {
	var b strings.Builder
	b.WriteString(CanonicalPrefix)
	writeField(&b, "number", revision.QuoteNumber)
	writeField(&b, "revision", fmt.Sprintf("%02d", revision.RevisionNumber))
	writeField(&b, "recipient_name", revision.RecipientName)
	writeField(&b, "recipient_company", revision.RecipientCompany)
	writeField(&b, "recipient_address", revision.RecipientAddress)
	writeField(&b, "subject", revision.Subject)
	writeField(&b, "incoterm", revision.Incoterm)
	writeField(&b, "validity_days", strconv.Itoa(int(revision.ValidityDays)))
	writeField(&b, "payment_term_days", strconv.Itoa(int(revision.PaymentTermDays)))
	writeField(&b, "lead_time_days", strconv.Itoa(int(revision.LeadTimeDays)))
	if revision.LeadTimeYears > 0 {
		writeField(&b, "lead_time_years", strconv.Itoa(int(revision.LeadTimeYears)))
	}
	if revision.LeadTimeMonths > 0 {
		writeField(&b, "lead_time_months", strconv.Itoa(int(revision.LeadTimeMonths)))
	}
	if revision.LeadTimeWeeks > 0 {
		writeField(&b, "lead_time_weeks", strconv.Itoa(int(revision.LeadTimeWeeks)))
	}
	writeField(&b, "discount_percent", strconv.Itoa(int(revision.DiscountPercent)))
	writeField(&b, "issuer", revision.IssuerName)
	writeField(&b, "currency", currency.Normalize(revision.Currency))
	if note := revision.Note; strings.TrimSpace(note) != "" {
		writeField(&b, "note", encodeNoteSource(note))
	}
	writeField(&b, "item_count", strconv.Itoa(len(revision.Items)))
	for i, item := range revision.Items {
		writeField(&b, fmt.Sprintf("item_%d", i+1), strings.Join([]string{
			item.Description,
			strconv.FormatInt(item.Qty, 10),
			item.UoM,
			strconv.FormatInt(item.UnitPrice, 10),
			strconv.FormatInt(item.Total, 10),
		}, "|"))
		if item.DiscountPercent > 0 {
			writeField(&b, fmt.Sprintf("item_%d_discount_percent", i+1),
				strconv.Itoa(int(item.DiscountPercent)))
		}
		if len(item.Subs) == 0 {
			continue
		}
		writeField(&b, fmt.Sprintf("item_%d_subs", i+1), strconv.Itoa(len(item.Subs)))
		for j, sub := range item.Subs {
			writeField(&b, fmt.Sprintf("item_%d_sub_%d", i+1, j+1), strings.Join([]string{
				sub.Description,
				strconv.FormatInt(sub.Qty, 10),
				sub.UoM,
				strconv.FormatInt(sub.UnitPrice, 10),
				strconv.FormatInt(sub.Total, 10),
			}, "|"))
			if sub.DiscountPercent > 0 {
				writeField(&b, fmt.Sprintf("item_%d_sub_%d_discount_percent", i+1, j+1),
					strconv.Itoa(int(sub.DiscountPercent)))
			}
			for k, detail := range sub.Details {
				writeField(&b, fmt.Sprintf("item_%d_sub_%d_detail_%d", i+1, j+1, k+1), detail)
			}
		}
	}
	writeField(&b, "subtotal", strconv.FormatInt(revision.Subtotal, 10))
	writeField(&b, "discount_amount", strconv.FormatInt(revision.DiscountAmount, 10))
	writeField(&b, "ppn_amount", strconv.FormatInt(revision.PpnAmount, 10))
	writeField(&b, "grand_total", strconv.FormatInt(revision.GrandTotal, 10))
	return []byte(b.String())
}

func writeField(b *strings.Builder, label, value string) {
	value = strings.ReplaceAll(strings.ReplaceAll(value, "\r\n", " "), "\n", " ")
	b.WriteString("\n")
	b.WriteString(label)
	b.WriteString(": ")
	b.WriteString(value)
}

func encodeNoteSource(value string) string {
	encoded, err := json.Marshal(value)
	if err != nil {
		return value
	}
	return string(encoded)
}

func CanonicalDigest(canonical []byte) string {
	sum := sha256.Sum256(canonical)
	return hex.EncodeToString(sum[:])
}

func SigningKeyID(publicKey ed25519.PublicKey) string {
	sum := sha256.Sum256(publicKey)
	return hex.EncodeToString(sum[:4])
}

func LoadSigningKey(encoded string) (ed25519.PrivateKey, error) {
	trimmed := strings.TrimSpace(encoded)
	if trimmed == "" {
		return nil, fmt.Errorf("signing key is required: set VERA_SIGNING_KEY to the base64 or hex Ed25519 private key")
	}
	raw, err := decodeKeyMaterial(trimmed)
	if err != nil {
		return nil, err
	}
	switch len(raw) {
	case ed25519.SeedSize:
		return ed25519.NewKeyFromSeed(raw), nil
	case ed25519.PrivateKeySize:
		return ed25519.PrivateKey(raw), nil
	default:
		return nil, fmt.Errorf("signing key must be %d bytes (seed) or %d bytes (expanded), got %d",
			ed25519.SeedSize, ed25519.PrivateKeySize, len(raw))
	}
}

func decodeKeyMaterial(encoded string) ([]byte, error) {
	if raw, err := hex.DecodeString(encoded); err == nil {
		return raw, nil
	}
	for _, encoding := range []*base64.Encoding{
		base64.StdEncoding, base64.RawStdEncoding, base64.URLEncoding, base64.RawURLEncoding,
	} {
		if raw, err := encoding.DecodeString(encoded); err == nil {
			return raw, nil
		}
	}
	return nil, fmt.Errorf("signing key is neither hex nor base64")
}

func SigningKeyFromEnvironment() (ed25519.PrivateKey, error) {
	return LoadSigningKey(os.Getenv("VERA_SIGNING_KEY"))
}

func SignCanonical(key ed25519.PrivateKey, canonical []byte) string {
	return base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, canonical))
}

func VerifyCanonical(publicKey ed25519.PublicKey, canonical []byte, signature string) bool {
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(signature))
	if err != nil {
		return false
	}
	return ed25519.Verify(publicKey, canonical, raw)
}
