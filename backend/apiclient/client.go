package apiclient

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"time"
)

type Client struct {
	token   func() string
	http    *http.Client
	baseURL string
}

type ConflictInfo struct {
	Code           string `json:"code"`
	CurrentState   string `json:"currentState"`
	UpdatedByName  string `json:"updatedByName"`
	UpdatedAt      string `json:"updatedAt"`
	CurrentVersion int64  `json:"currentVersion"`
	UpdatedBy      int64  `json:"updatedBy"`
}

type DeletionChangeInfo struct {
	Field  string `json:"field"`
	Label  string `json:"label"`
	Before string `json:"before"`
	After  string `json:"after"`
}

type DeletionConflictInfo struct {
	Changes []DeletionChangeInfo `json:"changes"`
	Preview json.RawMessage      `json:"preview"`
}

type TransportError struct{ Err error }

func (e *TransportError) Error() string {
	return "reach the quotation server: " + e.Err.Error()
}

func (e *TransportError) Unwrap() error { return e.Err }

func IsTransport(err error) bool {
	var transport *TransportError
	return errors.As(err, &transport)
}

type ExpiredInfo struct {
	ValidUntil       string `json:"validUntil"`
	DaysPastValidity int    `json:"daysPastValidity"`
}

type StatusError struct {
	Conflict   *ConflictInfo
	Deletion   *DeletionConflictInfo
	Expired    *ExpiredInfo
	StatusCode int
	Code       string
	Message    string
}

func (e *StatusError) Error() string { return e.Message }

func (e *StatusError) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct {
		Message string `json:"message"`
	}{Message: e.Message})
}

func StatusOf(err error) int {
	var status *StatusError
	if errors.As(err, &status) {
		return status.StatusCode
	}
	return 0
}

func ConflictOf(err error) *ConflictInfo {
	var status *StatusError
	if errors.As(err, &status) {
		return status.Conflict
	}
	return nil
}

func CodeOf(err error) string {
	var status *StatusError
	if errors.As(err, &status) {
		return status.Code
	}
	return ""
}

func DeletionOf(err error) *DeletionConflictInfo {
	var status *StatusError
	if errors.As(err, &status) {
		return status.Deletion
	}
	return nil
}

func ExpiredOf(err error) *ExpiredInfo {
	var status *StatusError
	if errors.As(err, &status) {
		return status.Expired
	}
	return nil
}

func (c *Client) BaseURL() string {
	return strings.TrimRight(c.baseURL, "/")
}

func (c *Client) SetTimeout(d time.Duration) {
	if d > 0 {
		c.http.Timeout = d
	}
}

func New(baseURL string, token func() string) *Client {
	if token == nil {
		token = func() string { return "" }
	}
	return &Client{
		baseURL: baseURL,
		token:   token,
		http:    &http.Client{Timeout: 30 * time.Second},
	}
}

func ValidateBaseURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("%q is not a usable API URL", raw)
	}
	if parsed.Scheme == "https" {
		return nil
	}
	if parsed.Scheme == "http" {
		host := parsed.Hostname()
		if host == "localhost" || host == "127.0.0.1" || host == "::1" {
			return nil
		}
		return fmt.Errorf("%s is plain http on a remote host; use https so passwords and tokens do not cross the network in clear", raw)
	}
	return fmt.Errorf("%q is not a usable HTTP(S) API URL", raw)
}

func (c *Client) do(method, path string, body any, out any) error {
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("encode API request: %w", err)
		}
		reader = bytes.NewReader(encoded)
	}
	request, err := http.NewRequest(method, c.baseURL+path, reader)
	if err != nil {
		return fmt.Errorf("build API request: %w", err)
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}

	response, err := c.http.Do(request)
	if err != nil {
		return &TransportError{Err: err}
	}
	defer response.Body.Close()

	if response.StatusCode == http.StatusUnauthorized {
		return decodeStatusError(response, "signed out; sign in again")
	}
	if response.StatusCode == http.StatusNoContent {
		return nil
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return decodeStatusError(response, "server request failed")
	}
	if out == nil {
		return nil
	}
	if err := json.NewDecoder(response.Body).Decode(out); err != nil {
		return fmt.Errorf("read server response: %w", err)
	}
	return nil
}

func apiError(response *http.Response, fallback string) string {
	body, err := io.ReadAll(io.LimitReader(response.Body, 4<<10))
	if err != nil {
		return fallback
	}
	return apiErrorBody(body, fallback)
}

func decodeStatusError(response *http.Response, fallback string) error {
	body, err := io.ReadAll(io.LimitReader(response.Body, 4<<10))
	if err != nil {
		return &StatusError{StatusCode: response.StatusCode, Message: fallback}
	}
	failure := &StatusError{
		StatusCode: response.StatusCode,
		Message:    apiErrorBody(body, fallback),
	}
	var envelope struct {
		Code             string               `json:"code"`
		CurrentState     string               `json:"currentState"`
		UpdatedByName    string               `json:"updatedByName"`
		UpdatedAt        string               `json:"updatedAt"`
		CurrentVersion   int64                `json:"currentVersion"`
		UpdatedBy        int64                `json:"updatedBy"`
		Changes          []DeletionChangeInfo `json:"changes"`
		Preview          json.RawMessage      `json:"preview"`
		ValidUntil       string               `json:"validUntil"`
		DaysPastValidity int                  `json:"daysPastValidity"`
	}
	if json.Unmarshal(body, &envelope) == nil {
		failure.Code = envelope.Code
		if envelope.Code == "po_version_conflict" {
			failure.Conflict = &ConflictInfo{
				Code:           envelope.Code,
				CurrentState:   envelope.CurrentState,
				CurrentVersion: envelope.CurrentVersion,
				UpdatedBy:      envelope.UpdatedBy,
				UpdatedByName:  envelope.UpdatedByName,
				UpdatedAt:      envelope.UpdatedAt,
			}
		}
		if envelope.Code == "deletion_chain_changed" {
			failure.Deletion = &DeletionConflictInfo{
				Changes: envelope.Changes,
				Preview: envelope.Preview,
			}
		}
		if envelope.Code == "quotation_expired" {
			failure.Expired = &ExpiredInfo{
				ValidUntil:       envelope.ValidUntil,
				DaysPastValidity: envelope.DaysPastValidity,
			}
		}
	}
	return failure
}

func (c *Client) PostForm(path string, form map[string]string) (string, error) {
	values := url.Values{}
	for key, value := range form {
		values.Set(key, value)
	}
	request, err := http.NewRequest(http.MethodPost, c.baseURL+path, strings.NewReader(values.Encode()))
	if err != nil {
		return "", fmt.Errorf("build form request: %w", err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return "", &TransportError{Err: err}
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("read server response: %w", err)
	}
	if response.StatusCode == http.StatusUnauthorized {
		return "", statusErrorFromBody(response.StatusCode, body, "signed out; sign in again")
	}
	if response.StatusCode >= 500 {
		return "", &StatusError{StatusCode: response.StatusCode, Message: apiErrorBody(body, "server request failed")}
	}
	return string(body), nil
}

func (c *Client) GetBody(path string) (string, error) {
	request, err := http.NewRequest(http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return "", fmt.Errorf("build API request: %w", err)
	}
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return "", &TransportError{Err: err}
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("read server response: %w", err)
	}
	if response.StatusCode == http.StatusUnauthorized {
		return "", statusErrorFromBody(response.StatusCode, body, "signed out; sign in again")
	}
	if response.StatusCode != http.StatusOK {
		return "", &StatusError{StatusCode: response.StatusCode, Message: apiErrorBody(body, "server request failed")}
	}
	return string(body), nil
}

func statusErrorFromBody(statusCode int, body []byte, fallback string) *StatusError {
	failure := &StatusError{StatusCode: statusCode, Message: apiErrorBody(body, fallback)}
	var envelope struct {
		Code string `json:"code"`
	}
	if json.Unmarshal(body, &envelope) == nil {
		failure.Code = envelope.Code
	}
	return failure
}

func apiErrorBody(body []byte, fallback string) string {
	var problem struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(body, &problem) != nil || problem.Error == "" {
		return fallback
	}
	if len(problem.Error) > 200 {
		return problem.Error[:200]
	}
	return problem.Error
}

func (c *Client) Health() error {
	return c.Get("/healthz", nil)
}

func (c *Client) Get(path string, out any) error {
	return c.do(http.MethodGet, path, nil, out)
}

func (c *Client) Post(path string, body, out any) error {
	return c.do(http.MethodPost, path, body, out)
}

func (c *Client) Put(path string, body, out any) error {
	return c.do(http.MethodPut, path, body, out)
}

func (c *Client) Patch(path string, body, out any) error {
	return c.do(http.MethodPatch, path, body, out)
}

func (c *Client) Delete(path string, out any) error {
	return c.do(http.MethodDelete, path, nil, out)
}

func (c *Client) DeleteWithBody(path string, body, out any) error {
	return c.do(http.MethodDelete, path, body, out)
}

func (c *Client) Upload(path, fieldName, filename string, data []byte, out any) error {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile(fieldName, filename)
	if err != nil {
		return fmt.Errorf("build upload: %w", err)
	}
	if _, err := part.Write(data); err != nil {
		return fmt.Errorf("build upload: %w", err)
	}
	if err := writer.Close(); err != nil {
		return fmt.Errorf("build upload: %w", err)
	}
	request, err := http.NewRequest(http.MethodPost, c.baseURL+path, &body)
	if err != nil {
		return fmt.Errorf("build API request: %w", err)
	}
	request.Header.Set("Content-Type", writer.FormDataContentType())
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return &TransportError{Err: err}
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized {
		return &StatusError{StatusCode: response.StatusCode, Message: "signed out; sign in again"}
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return &StatusError{StatusCode: response.StatusCode, Message: apiError(response, "server request failed")}
	}
	if out == nil {
		return nil
	}
	if err := json.NewDecoder(response.Body).Decode(out); err != nil {
		return fmt.Errorf("decode server response: %w", err)
	}
	return nil
}

func (c *Client) GetBytes(path string) (data []byte, header http.Header, err error) {
	request, err := http.NewRequest(http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return nil, nil, fmt.Errorf("build API request: %w", err)
	}
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, nil, &TransportError{Err: err}
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized {
		return nil, nil, &StatusError{StatusCode: response.StatusCode, Message: "signed out; sign in again"}
	}
	if response.StatusCode != http.StatusOK {
		return nil, nil, &StatusError{StatusCode: response.StatusCode, Message: apiError(response, "server request failed")}
	}
	data, err = io.ReadAll(io.LimitReader(response.Body, 512<<20))
	if err != nil {
		return nil, nil, fmt.Errorf("read download: %w", err)
	}
	return data, response.Header.Clone(), nil
}

func (c *Client) Download(path, defaultName string) (filename string, data []byte, err error) {
	data, header, err := c.GetBytes(path)
	if err != nil {
		return "", nil, err
	}
	filename = defaultName
	if _, params, err := mime.ParseMediaType(header.Get("Content-Disposition")); err == nil {
		if name := params["filename"]; name != "" {
			filename = filepath.Base(name)
		}
	}
	return filename, data, nil
}

func (c *Client) OpenDownload(path, defaultName string) (filename string, size int64, body io.ReadCloser, err error) {
	request, err := http.NewRequest(http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return "", 0, nil, fmt.Errorf("build API request: %w", err)
	}
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return "", 0, nil, &TransportError{Err: err}
	}
	if response.StatusCode == http.StatusUnauthorized {
		response.Body.Close()
		return "", 0, nil, &StatusError{StatusCode: response.StatusCode, Message: "signed out; sign in again"}
	}
	if response.StatusCode != http.StatusOK {
		statusErr := decodeStatusError(response, "server request failed")
		response.Body.Close()
		return "", 0, nil, statusErr
	}
	filename = defaultName
	if _, params, parseErr := mime.ParseMediaType(response.Header.Get("Content-Disposition")); parseErr == nil {
		if name := params["filename"]; name != "" {
			filename = filepath.Base(name)
		}
	}
	return filename, response.ContentLength, response.Body, nil
}

func (c *Client) UploadFile(path, fieldName, filename string, data io.Reader, size int64, out any) error {
	reader, writer := io.Pipe()
	multipartWriter := multipart.NewWriter(writer)
	contentType := multipartWriter.FormDataContentType()
	done := make(chan error, 1)
	go func() {
		part, err := multipartWriter.CreateFormFile(fieldName, filename)
		if err == nil {
			var written int64
			written, err = io.Copy(part, data)
			if err == nil && size >= 0 && written != size {
				err = fmt.Errorf("expected %d bytes, read %d", size, written)
			}
		}
		if closeErr := multipartWriter.Close(); err == nil {
			err = closeErr
		}
		_ = writer.CloseWithError(err)
		done <- err
	}()
	request, err := http.NewRequest(http.MethodPost, c.baseURL+path, reader)
	if err != nil {
		reader.Close()
		<-done
		return fmt.Errorf("build API request: %w", err)
	}
	request.ContentLength = -1
	request.Header.Set("Content-Type", contentType)
	if token := c.token(); token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		reader.Close()
		<-done
		return &TransportError{Err: err}
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized {
		reader.Close()
		<-done
		return &StatusError{StatusCode: response.StatusCode, Message: "signed out; sign in again"}
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		message := apiError(response, "server request failed")
		reader.Close()
		<-done
		return &StatusError{StatusCode: response.StatusCode, Message: message}
	}
	var decodeErr error
	if out != nil {
		decodeErr = json.NewDecoder(response.Body).Decode(out)
	}
	reader.Close()
	writeErr := <-done
	if decodeErr != nil {
		return fmt.Errorf("decode server response: %w", decodeErr)
	}
	if writeErr != nil {
		return fmt.Errorf("build upload: %w", writeErr)
	}
	return nil
}
