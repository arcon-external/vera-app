package auth

import (
	"time"

	"vera-app/backend/store"
)

func NewStaticService(user store.AuthUser, err error) *Service {
	service := &Service{
		limiter: NewRateLimiter(5, time.Minute),
	}
	service.setStaticForTest(user, err)
	return service
}

const testOrganizationID = "00000000-0000-0000-0000-000000000001"

func StaffTestService() *Service {
	return NewStaticService(store.AuthUser{
		ID:       1,
		OrgID:    testOrganizationID,
		Email:    "staff@example.com",
		Role:     "staff",
		IsActive: true,
	}, nil)
}

func AdminTestService() *Service {
	return NewStaticService(store.AuthUser{
		ID:       2,
		OrgID:    testOrganizationID,
		Email:    "admin@example.com",
		Role:     "admin",
		IsActive: true,
	}, nil)
}
