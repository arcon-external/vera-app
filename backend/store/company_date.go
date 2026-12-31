package store

import "time"

var companyLocation = time.FixedZone("WIB", 7*60*60)

func companyToday(now time.Time) time.Time {
	local := now.In(companyLocation)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}
