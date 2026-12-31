package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
)

func NewQuotationUUID() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate quotation uuid: %w", err)
	}
	raw[6] = (raw[6] & 0x0f) | 0x40
	raw[8] = (raw[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(raw)
	return encoded[0:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" +
		encoded[16:20] + "-" + encoded[20:32], nil
}

func (s *Store) GetQuotationUUIDByNumber(ctx context.Context, quoteNumber string) (string, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return "", err
	}
	var uuid string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT uuid::text FROM %s.quotations WHERE quote_number = $1`, s.configSchema()),
		quoteNumber).Scan(&uuid); err != nil {
		return "", fmt.Errorf("quotation %q not found", quoteNumber)
	}
	return uuid, nil
}
