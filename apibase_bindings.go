//go:build bindings

package main

func apiBaseURL() (string, error) {
	return "https://bindings.invalid", nil
}

func appEnvironment() string {
	return "production"
}

func appTitle() string {
	return "Vera"
}
