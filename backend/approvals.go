package backend

import (
	"net/url"
	"strconv"
)

type ApprovalReviewDTO struct {
	ID            int64  `json:"id"`
	RequestID     int64  `json:"requestId"`
	ReviewerID    int64  `json:"reviewerId"`
	ReviewerName  string `json:"reviewerName"`
	ReviewerEmail string `json:"reviewerEmail"`
	Decision      string `json:"decision"`
	Feedback      string `json:"feedback"`
	ReviewedAt    string `json:"reviewedAt"`
}

type ApprovalRequestDTO struct {
	ID               int64               `json:"id"`
	TeamID           *int64              `json:"teamId"`
	TeamName         string              `json:"teamName"`
	DocumentType     string              `json:"documentType"`
	DocumentID       int64               `json:"documentId"`
	DocumentLabel    string              `json:"documentLabel"`
	ContentHash      string              `json:"contentHash"`
	SubmittedBy      int64               `json:"submittedBy"`
	SubmitterName    string              `json:"submitterName"`
	SubmitterEmail   string              `json:"submitterEmail"`
	SubmittedAt      string              `json:"submittedAt"`
	Status           string              `json:"status"`
	DecidedAt        string              `json:"decidedAt"`
	DecidedBy        *int64              `json:"decidedBy"`
	DeciderName      string              `json:"deciderName"`
	DecisionFeedback string              `json:"decisionFeedback"`
	Reviews          []ApprovalReviewDTO `json:"reviews"`
}

type DocumentApprovalStatusDTO struct {
	ApprovalRequired   bool                `json:"approvalRequired"`
	EffectiveStatus    string              `json:"effectiveStatus"`
	CurrentContentHash string              `json:"currentContentHash"`
	Latest             *ApprovalRequestDTO `json:"latest"`
}

type ApprovalQueueDTO struct {
	Requests     []ApprovalRequestDTO `json:"requests"`
	PendingCount int                  `json:"pendingCount"`
}

type ApprovalAPI struct{}

func NewApprovalAPI() *ApprovalAPI {
	return &ApprovalAPI{}
}

func normalizeApprovalRequestDTO(request ApprovalRequestDTO) ApprovalRequestDTO {
	if request.Reviews == nil {
		request.Reviews = []ApprovalReviewDTO{}
	}
	return request
}

func (a *ApprovalAPI) GetStatus(documentType string, documentID int64) (DocumentApprovalStatusDTO, error) {
	client, err := api()
	if err != nil {
		return DocumentApprovalStatusDTO{}, err
	}
	values := url.Values{}
	values.Set("documentType", documentType)
	values.Set("documentId", strconv.FormatInt(documentID, 10))
	var status DocumentApprovalStatusDTO
	if err := client.Get("/v1/approvals/status?"+values.Encode(), &status); err != nil {
		return DocumentApprovalStatusDTO{}, err
	}
	if status.Latest != nil {
		latest := normalizeApprovalRequestDTO(*status.Latest)
		status.Latest = &latest
	}
	return status, nil
}

func (a *ApprovalAPI) Submit(documentType string, documentID int64, teamID int64) (ApprovalRequestDTO, error) {
	client, err := api()
	if err != nil {
		return ApprovalRequestDTO{}, err
	}
	body := map[string]any{
		"documentType": documentType,
		"documentId":   documentID,
	}
	if teamID > 0 {
		body["teamId"] = teamID
	}
	var request ApprovalRequestDTO
	if err := client.Post("/v1/approvals/submit", body, &request); err != nil {
		return ApprovalRequestDTO{}, err
	}
	return normalizeApprovalRequestDTO(request), nil
}

func (a *ApprovalAPI) ListQueue(includeDecided bool) (ApprovalQueueDTO, error) {
	client, err := api()
	if err != nil {
		return ApprovalQueueDTO{}, err
	}
	values := url.Values{}
	values.Set("includeDecided", strconv.FormatBool(includeDecided))
	var queue ApprovalQueueDTO
	if err := client.Get("/v1/approvals/queue?"+values.Encode(), &queue); err != nil {
		return ApprovalQueueDTO{}, err
	}
	if queue.Requests == nil {
		queue.Requests = []ApprovalRequestDTO{}
	}
	for index := range queue.Requests {
		queue.Requests[index] = normalizeApprovalRequestDTO(queue.Requests[index])
	}
	return queue, nil
}

func (a *ApprovalAPI) ListMine() ([]ApprovalRequestDTO, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Requests []ApprovalRequestDTO `json:"requests"`
	}
	if err := client.Get("/v1/approvals/mine", &response); err != nil {
		return nil, err
	}
	requests := make([]ApprovalRequestDTO, 0, len(response.Requests))
	for _, request := range response.Requests {
		requests = append(requests, normalizeApprovalRequestDTO(request))
	}
	return requests, nil
}

func (a *ApprovalAPI) Decide(requestID int64, decision, feedback string) (ApprovalRequestDTO, error) {
	client, err := api()
	if err != nil {
		return ApprovalRequestDTO{}, err
	}
	var request ApprovalRequestDTO
	if err := client.Post("/v1/approvals/"+strconv.FormatInt(requestID, 10)+"/decide", map[string]string{
		"decision": decision,
		"feedback": feedback,
	}, &request); err != nil {
		return ApprovalRequestDTO{}, err
	}
	return normalizeApprovalRequestDTO(request), nil
}
