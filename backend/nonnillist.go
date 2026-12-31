package backend

func NonNilList[T any](items []T) []T {
	if items == nil {
		return []T{}
	}
	return items
}
