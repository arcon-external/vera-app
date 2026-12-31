//go:build !dev || production

package main

const productionAPIURL = "https://api.arconpentapersada.co.id"

func apiBaseURL() (string, error) {
	return productionAPIURL, nil
}
