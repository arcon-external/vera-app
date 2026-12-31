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

func StaffTestService() *Service {
	return NewStaticService(store.AuthUser{
		ID:       1,
		Email:    "staff@example.com",
		Role:     "staff",
		IsActive: true,
	}, nil)
}

func AdminTestService() *Service {
	return NewStaticService(store.AuthUser{
		ID:       2,
		Email:    "admin@example.com",
		Role:     "admin",
		IsActive: true,
	}, nil)
}
