//go:build (!dev || production) && !staging

package main

const productionAPIURL = "https://api.arconpentapersada.co.id"

func apiBaseURL() (string, error) {
	return productionAPIURL, nil
}

func appEnvironment() string {
	return "production"
}

func appTitle() string {
	return "Vera"
}
