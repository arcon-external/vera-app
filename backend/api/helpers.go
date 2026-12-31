package api

import (
	"vera-app/backend/currency"
)

func formatMoney(code string, value int64) string {
	if value < 0 {
		value = 0
	}
	return currency.FormatAmount(code, uint64(value))
}

func formatSignedMoney(code string, value int64) string {
	return currency.FormatSignedAmount(code, value)
}

func moneyWithSymbol(code string, value int64) string {
	return currency.Decorate(code, formatMoney(code, value))
}
