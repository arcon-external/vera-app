package main

import (
	"context"
	"fmt"

	"vera-app/backend"
	"vera-app/backend/store"
)

func (a *app) localQuotation() (*backend.Quotation, error) {
	client, err := a.client()
	if err != nil {
		return nil, err
	}

	var me struct {
		ID          int64  `json:"id"`
		Email       string `json:"email"`
		DisplayName string `json:"displayName"`
		Role        string `json:"role"`
	}
	if err := client.Get("/v1/auth/me", &me); err != nil {
		return nil, err
	}
	user := store.AuthUser{
		ID:          me.ID,
		Email:       me.Email,
		DisplayName: me.DisplayName,
		Role:        me.Role,
		IsActive:    true,
	}

	backend.ConfigureAPI(client)

	templates := &backend.Quotation{}
	if err := backend.Startup(templates, context.Background()); err != nil {
		return nil, fmt.Errorf("load the embedded templates: %w", err)
	}

	quotation := backend.NewQuotationForRequest(context.Background(), nil, user, templates)

	if _, err := quotation.ListCustomers(); err != nil {
		return nil, err
	}
	if err := quotation.RefreshCompanyIdentity(); err != nil {
		a.warn("could not load the company profile, using the built-in letterhead: %v", err)
	}
	return quotation, nil
}
