package currency

import (
	"fmt"
	"strconv"
	"strings"
)

const DefaultCode = "IDR"

type Info struct {
	Code         string
	Exponent     int
	Symbol       string
	SymbolAfter  bool
	SymbolSpaced bool
	GroupSep     string
	DecimalSep   string
}

var catalogue = map[string]Info{
	"IDR": {Code: "IDR", Exponent: 0, Symbol: "Rp", GroupSep: ".", DecimalSep: ","},
	"USD": {Code: "USD", Exponent: 2, Symbol: "$", GroupSep: ",", DecimalSep: "."},
	"EUR": {Code: "EUR", Exponent: 2, Symbol: "€", SymbolAfter: true, SymbolSpaced: true, GroupSep: ".", DecimalSep: ","},
	"SGD": {Code: "SGD", Exponent: 2, Symbol: "S$", GroupSep: ",", DecimalSep: "."},
	"MYR": {Code: "MYR", Exponent: 2, Symbol: "RM", GroupSep: ",", DecimalSep: "."},
	"JPY": {Code: "JPY", Exponent: 0, Symbol: "¥", GroupSep: ",", DecimalSep: "."},
	"CNY": {Code: "CNY", Exponent: 2, Symbol: "CN¥", GroupSep: ",", DecimalSep: "."},
	"HKD": {Code: "HKD", Exponent: 2, Symbol: "HK$", GroupSep: ",", DecimalSep: "."},
	"AUD": {Code: "AUD", Exponent: 2, Symbol: "A$", GroupSep: ",", DecimalSep: "."},
	"GBP": {Code: "GBP", Exponent: 2, Symbol: "£", GroupSep: ",", DecimalSep: "."},
	"THB": {Code: "THB", Exponent: 2, Symbol: "฿", GroupSep: ",", DecimalSep: "."},
	"PHP": {Code: "PHP", Exponent: 2, Symbol: "₱", GroupSep: ",", DecimalSep: "."},
	"VND": {Code: "VND", Exponent: 0, Symbol: "₫", SymbolAfter: true, SymbolSpaced: true, GroupSep: ".", DecimalSep: ","},
	"KRW": {Code: "KRW", Exponent: 0, Symbol: "₩", GroupSep: ",", DecimalSep: "."},
	"INR": {Code: "INR", Exponent: 2, Symbol: "₹", GroupSep: ",", DecimalSep: "."},
	"AED": {Code: "AED", Exponent: 2, Symbol: "AED", SymbolSpaced: true, GroupSep: ",", DecimalSep: "."},
}

func Codes() []string {
	out := make([]string, 0, len(catalogue))
	for code := range catalogue {
		out = append(out, code)
	}
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j] < out[j-1]; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}

func Lookup(code string) (Info, bool) {
	info, ok := catalogue[strings.ToUpper(strings.TrimSpace(code))]
	return info, ok
}

func Normalize(code string) string {
	if info, ok := Lookup(code); ok {
		return info.Code
	}
	return DefaultCode
}

func pow10(exp int) int64 {
	multiplier := int64(1)
	for i := 0; i < exp; i++ {
		multiplier *= 10
	}
	return multiplier
}

func groupThousands(digits, sep string) string {
	if len(digits) <= 3 {
		return digits
	}
	var parts []string
	for len(digits) > 3 {
		parts = append([]string{digits[len(digits)-3:]}, parts...)
		digits = digits[:len(digits)-3]
	}
	parts = append([]string{digits}, parts...)
	return strings.Join(parts, sep)
}

func FormatAmount(code string, minor uint64) string {
	info, ok := Lookup(code)
	if !ok {
		info = catalogue[DefaultCode]
	}
	if info.Exponent == 0 {
		return groupThousands(strconv.FormatUint(minor, 10), info.GroupSep)
	}
	divisor := uint64(pow10(info.Exponent))
	major, fraction := minor/divisor, minor%divisor
	padded := strconv.FormatUint(fraction, 10)
	for len(padded) < info.Exponent {
		padded = "0" + padded
	}
	return groupThousands(strconv.FormatUint(major, 10), info.GroupSep) + info.DecimalSep + padded
}

func FormatSignedAmount(code string, minor int64) string {
	if minor < 0 {
		return "-" + FormatAmount(code, uint64(-minor))
	}
	return FormatAmount(code, uint64(minor))
}

func Affixes(code string) (prefix, suffix string) {
	info, ok := Lookup(code)
	if !ok {
		info = catalogue[DefaultCode]
	}
	if info.SymbolAfter {
		if info.SymbolSpaced {
			return "", " " + info.Symbol
		}
		return "", info.Symbol
	}
	if info.SymbolSpaced {
		return info.Symbol + " ", ""
	}
	return info.Symbol, ""
}

func Decorate(code, bare string) string {
	prefix, suffix := Affixes(code)
	return prefix + bare + suffix
}

func ParseMinor(code, text string) (int64, error) {
	info, ok := Lookup(code)
	if !ok {
		info = catalogue[DefaultCode]
	}
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return 0, fmt.Errorf("amount is required")
	}
	negative := false
	if strings.HasPrefix(trimmed, "-") {
		negative = true
		trimmed = strings.TrimSpace(trimmed[1:])
	}
	if trimmed == "" {
		return 0, fmt.Errorf("amount %q is not a number", text)
	}

	intPart, fracPart := trimmed, ""
	if info.Exponent > 0 {
		if i := strings.LastIndex(trimmed, info.DecimalSep); i >= 0 {
			intPart, fracPart = trimmed[:i], trimmed[i+len(info.DecimalSep):]
		}
	} else if strings.Contains(trimmed, info.DecimalSep) && info.DecimalSep != info.GroupSep {
		return 0, fmt.Errorf("amount %q carries a fraction %s has no minor unit for", text, info.Code)
	}
	if strings.Contains(fracPart, info.GroupSep) || strings.Contains(intPart, info.DecimalSep) {
		return 0, fmt.Errorf("amount %q mixes separators", text)
	}
	if len(fracPart) > info.Exponent {
		return 0, fmt.Errorf("amount %q carries more than %d decimal places", text, info.Exponent)
	}
	for len(fracPart) < info.Exponent {
		fracPart += "0"
	}

	digits := intPart
	if info.GroupSep != "" && strings.Contains(intPart, info.GroupSep) {
		groups := strings.Split(intPart, info.GroupSep)
		if len(groups[0]) < 1 || len(groups[0]) > 3 {
			return 0, fmt.Errorf("amount %q is not grouped in threes", text)
		}
		for _, group := range groups[1:] {
			if len(group) != 3 {
				return 0, fmt.Errorf("amount %q is not grouped in threes", text)
			}
		}
		digits = strings.Join(groups, "")
	}
	if digits == "" {
		return 0, fmt.Errorf("amount %q is not a number", text)
	}
	for _, r := range digits + fracPart {
		if r < '0' || r > '9' {
			return 0, fmt.Errorf("amount %q is not a number", text)
		}
	}
	major, err := strconv.ParseInt(digits, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("amount %q is out of range", text)
	}
	var fraction int64
	if fracPart != "" {
		fraction, err = strconv.ParseInt(fracPart, 10, 64)
		if err != nil {
			return 0, fmt.Errorf("amount %q is out of range", text)
		}
	}
	minor := major*pow10(info.Exponent) + fraction
	if negative {
		minor = -minor
	}
	return minor, nil
}

type CurrencyInfo struct {
	Code         string `json:"code"`
	Exponent     int    `json:"exponent"`
	Symbol       string `json:"symbol"`
	Position     string `json:"position"`
	GroupSep     string `json:"groupSep"`
	DecimalSep   string `json:"decimalSep"`
	SymbolSpaced bool   `json:"symbolSpaced"`
}

func Catalogue() []CurrencyInfo {
	codes := Codes()
	out := make([]CurrencyInfo, 0, len(codes))
	for _, code := range codes {
		info := catalogue[code]
		position := "before"
		if info.SymbolAfter {
			position = "after"
		}
		out = append(out, CurrencyInfo{
			Code:         info.Code,
			Exponent:     info.Exponent,
			Symbol:       info.Symbol,
			Position:     position,
			GroupSep:     info.GroupSep,
			DecimalSep:   info.DecimalSep,
			SymbolSpaced: info.SymbolSpaced,
		})
	}
	return out
}
