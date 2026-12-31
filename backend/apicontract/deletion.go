package apicontract

type DeletionRecordRow struct {
	Type             string  `json:"type"`
	ID               int64   `json:"id"`
	UUID             string  `json:"uuid"`
	DocumentNumber   string  `json:"documentNumber"`
	SourceReference  string  `json:"sourceReference,omitempty"`
	Label            string  `json:"label"`
	State            string  `json:"state,omitempty"`
	Version          int64   `json:"version,omitempty"`
	Revisions        []int16 `json:"revisions,omitempty"`
	DocumentVersions int     `json:"documentVersions,omitempty"`
	HistoryEntries   int     `json:"historyEntries,omitempty"`
}

type DeletionScopeRow struct {
	Scope             string              `json:"scope"`
	Available         bool                `json:"available"`
	UnavailableReason string              `json:"unavailableReason,omitempty"`
	RequiresChallenge bool                `json:"requiresChallenge"`
	Removes           []DeletionRecordRow `json:"removes"`
	Preserves         []DeletionRecordRow `json:"preserves"`
}

type DeletionPreviewResponse struct {
	TargetType          string             `json:"targetType"`
	TargetID            int64              `json:"targetId"`
	TargetUUID          string             `json:"targetUuid"`
	DocumentNumber      string             `json:"documentNumber"`
	DocumentNumberLabel string             `json:"documentNumberLabel"`
	QuoteNumber         string             `json:"quoteNumber"`
	PONumber            string             `json:"poNumber,omitempty"`
	CustomerName        string             `json:"customerName"`
	State               string             `json:"state"`
	SourceMissing       bool               `json:"sourceMissing"`
	Version             int64              `json:"version,omitempty"`
	Fingerprint         string             `json:"fingerprint"`
	Scopes              []DeletionScopeRow `json:"scopes"`
}

type DeletionPreviewRequest struct {
	TargetType string `json:"targetType"`
	TargetID   int64  `json:"targetId"`
}

type DeletionChallengeRequest struct {
	TargetType          string `json:"targetType"`
	TargetID            int64  `json:"targetId"`
	Scope               string `json:"scope"`
	ExpectedFingerprint string `json:"expectedFingerprint"`
}

type DeletionChallengeResponse struct {
	ChallengeID string `json:"challengeId"`
	Letters     string `json:"letters"`
	ExpiresAt   string `json:"expiresAt"`
	Fingerprint string `json:"fingerprint"`
}

type DeletionConfirmRequest struct {
	TargetType          string `json:"targetType"`
	TargetID            int64  `json:"targetId"`
	Scope               string `json:"scope"`
	Reason              string `json:"reason"`
	TypedNumber         string `json:"typedNumber"`
	ExpectedFingerprint string `json:"expectedFingerprint"`
	ChallengeID         string `json:"challengeId,omitempty"`
	ChallengeLetters    string `json:"challengeLetters,omitempty"`
}

type DeletionChangeRow struct {
	Field  string `json:"field"`
	Label  string `json:"label"`
	Before string `json:"before"`
	After  string `json:"after"`
}

type DeletionConfirmResponse struct {
	Removed  []DeletionRecordRow `json:"removed"`
	AuditIDs []int64             `json:"auditIds"`
}

type DeletionChangedResponse struct {
	Error   string                   `json:"error"`
	Code    string                   `json:"code"`
	Changes []DeletionChangeRow      `json:"changes"`
	Preview *DeletionPreviewResponse `json:"preview,omitempty"`
}
