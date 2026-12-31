package backend

import (
	"encoding/base64"
	"fmt"

	qrcode "github.com/skip2/go-qrcode"
)

const verificationQRSize = 320

func BuildVerificationQR(url string) (string, error) {
	if url == "" {
		return "", fmt.Errorf("verification URL is required")
	}
	png, err := qrcode.Encode(url, qrcode.Medium, verificationQRSize)
	if err != nil {
		return "", fmt.Errorf("encode verification QR: %w", err)
	}
	return base64.StdEncoding.EncodeToString(png), nil
}
