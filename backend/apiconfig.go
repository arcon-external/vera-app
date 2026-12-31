package backend

import (
	"fmt"

	"vera-app/backend/apiclient"
)

var apiClient *apiclient.Client

func ConfigureAPI(client *apiclient.Client) {
	apiClient = client
}

func api() (*apiclient.Client, error) {
	if apiClient == nil {
		return nil, fmt.Errorf("API client is not configured")
	}
	return apiClient, nil
}
