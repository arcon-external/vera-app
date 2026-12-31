package api

import (
	"context"

	"vera-app/backend/store"
)

func (s *Server) organizationContext(requestContext context.Context) (context.Context, error) {
	org, err := s.database.DefaultOrganization(requestContext)
	if err != nil {
		return requestContext, err
	}
	return store.ContextWithOrg(requestContext, org.ID), nil
}
