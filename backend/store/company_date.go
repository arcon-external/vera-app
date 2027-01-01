package store

import "time"

var companyLocation = time.FixedZone("WIB", 7*60*60)

func CompanyDateOnly(value time.Time) time.Time {
	local := value.In(companyLocation)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}

func companyToday(now time.Time) time.Time {
	return CompanyDateOnly(now)
}
