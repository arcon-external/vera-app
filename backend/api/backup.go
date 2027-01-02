package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

const maxBackupDownload = 512 << 20

const gcsChunkSize = 4 << 20

const gcsMaxAttempts = 5

const gcsUploadMaxAttempts = 12

const gcsUploadNoProgressLimit = 3

const gcsListMaxPages = 1000

const gcsListMaxBytes = 16 << 20

const gcsCleanupTimeout = 5 * time.Second

const maxGCSClients = 64

var gcsRetryBaseDelay = 100 * time.Millisecond

var gcsDefaultBaseURL = "https://storage.googleapis.com"

var errBackupTooLarge = errors.New("backup download exceeds size limit")

type backupSource interface {
	latest(ctx context.Context) (name string, body io.ReadCloser, size int64, err error)
}

type backupSink interface {
	put(ctx context.Context, name string, body io.Reader, size int64) error
}

func (s *Server) SetBackupSink(sink backupSink) {
	s.sink = sink
}

type gcsClient struct {
	bucket      string
	baseURL     string
	httpClient  *http.Client
	tokenSource oauth2.TokenSource
}

func newGCSClient(_ context.Context, bucket string) (*gcsClient, error) {
	tokenSource, err := google.DefaultTokenSource(context.Background(), "https://www.googleapis.com/auth/devstorage.read_write")
	if err != nil {
		return nil, fmt.Errorf("open backup storage credentials: %w", err)
	}
	return &gcsClient{
		bucket:      bucket,
		baseURL:     gcsDefaultBaseURL,
		httpClient:  &http.Client{},
		tokenSource: tokenSource,
	}, nil
}

func gcsCredentialFingerprint() string {
	var entries []string
	for _, entry := range os.Environ() {
		name, _, _ := strings.Cut(entry, "=")
		if strings.HasPrefix(name, "GOOGLE_") || strings.HasPrefix(name, "GCE_") || strings.HasPrefix(name, "CLOUDSDK_") {
			entries = append(entries, entry)
		}
	}
	sort.Strings(entries)
	sum := sha256.Sum256([]byte(strings.Join(entries, "\x00")))
	return hex.EncodeToString(sum[:16])
}

func (s *Server) gcsClient(ctx context.Context, bucket string) (*gcsClient, error) {
	key := bucket + "\x00" + gcsCredentialFingerprint()
	s.gcsMu.Lock()
	if client := s.gcsClients[key]; client != nil {
		s.gcsMu.Unlock()
		return client, nil
	}
	s.gcsMu.Unlock()
	client, err := newGCSClient(ctx, bucket)
	if err != nil {
		return nil, err
	}
	s.gcsMu.Lock()
	defer s.gcsMu.Unlock()
	if existing := s.gcsClients[key]; existing != nil {
		return existing, nil
	}
	if s.gcsClients == nil {
		s.gcsClients = make(map[string]*gcsClient)
	}
	if len(s.gcsClients) >= maxGCSClients {
		s.gcsClients = make(map[string]*gcsClient)
	}
	s.gcsClients[key] = client
	return client, nil
}

type gcsBackupSink struct {
	client *gcsClient
	server *Server
	bucket string
}

func (g *gcsBackupSink) resolve(ctx context.Context) (*gcsClient, error) {
	if g.client != nil {
		return g.client, nil
	}
	if g.server != nil {
		return g.server.gcsClient(ctx, g.bucket)
	}
	return newGCSClient(ctx, g.bucket)
}

func validateUploadSize(size int64) error {
	if size < 0 {
		return fmt.Errorf("upload snapshot: missing size")
	}
	if size > maxBackupDownload {
		return fmt.Errorf("upload snapshot: size %d exceeds %d", size, maxBackupDownload)
	}
	return nil
}

func (g *gcsBackupSink) put(ctx context.Context, name string, body io.Reader, size int64) error {
	if err := validateUploadSize(size); err != nil {
		return err
	}
	client, err := g.resolve(ctx)
	if err != nil {
		return err
	}
	return client.upload(ctx, name, body, size)
}

func (s *Server) snapshotSink() (backupSink, string) {
	if s.sink != nil {
		return s.sink, ""
	}
	if bucket := os.Getenv("VERA_BACKUP_BUCKET"); bucket != "" {
		return &gcsBackupSink{server: s, bucket: bucket}, bucket
	}
	return nil, ""
}

func (s *Server) SetBackupSource(source backupSource) {
	s.backups = source
}

type dirBackupSource struct {
	dir string
}

func (d *dirBackupSource) latest(ctx context.Context) (string, io.ReadCloser, int64, error) {
	entries, err := os.ReadDir(d.dir)
	if err != nil {
		return "", nil, 0, fmt.Errorf("read backup directory: %w", err)
	}
	type candidate struct {
		path    string
		modTime int64
	}
	var dumps []candidate
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasPrefix(name, "vera-") || !strings.HasSuffix(name, ".dump") {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		dumps = append(dumps, candidate{filepath.Join(d.dir, name), info.ModTime().UnixNano()})
	}
	if len(dumps) == 0 {
		return "", nil, 0, fmt.Errorf("no backups available")
	}
	sort.Slice(dumps, func(i, j int) bool { return dumps[i].modTime > dumps[j].modTime })
	file, err := os.Open(dumps[0].path)
	if err != nil {
		return "", nil, 0, fmt.Errorf("read newest dump: %w", err)
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return "", nil, 0, fmt.Errorf("read newest dump: %w", err)
	}
	if info.Size() > maxBackupDownload {
		file.Close()
		return "", nil, 0, fmt.Errorf("newest dump exceeds 512MB")
	}
	return filepath.Base(dumps[0].path), file, info.Size(), nil
}

type gcsBackupSource struct {
	client *gcsClient
	server *Server
	bucket string
}

func (g *gcsBackupSource) resolve(ctx context.Context) (*gcsClient, error) {
	if g.client != nil {
		return g.client, nil
	}
	if g.server != nil {
		return g.server.gcsClient(ctx, g.bucket)
	}
	return newGCSClient(ctx, g.bucket)
}

func (g *gcsBackupSource) latest(ctx context.Context) (string, io.ReadCloser, int64, error) {
	client, err := g.resolve(ctx)
	if err != nil {
		return "", nil, 0, err
	}
	return client.download(ctx)
}

func (c *gcsClient) token(ctx context.Context) (string, error) {
	token, err := c.tokenSource.Token()
	if err != nil {
		return "", fmt.Errorf("acquire backup storage token: %w", err)
	}
	if token.AccessToken == "" {
		return "", fmt.Errorf("acquire backup storage token: empty access token")
	}
	return token.AccessToken, nil
}

func transientStatus(status int) bool {
	switch status {
	case http.StatusTooManyRequests, http.StatusInternalServerError, http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return true
	default:
		return false
	}
}

func waitRetry(ctx context.Context, attempt int) error {
	delay := gcsRetryBaseDelay * time.Duration(1<<(attempt-1))
	if delay > 2*time.Second {
		delay = 2 * time.Second
	}
	if delay <= 0 {
		return nil
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func (c *gcsClient) do(ctx context.Context, retry bool, build func() (*http.Request, error)) (*http.Response, error) {
	return c.doWithClient(ctx, c.httpClient, retry, build)
}

func (c *gcsClient) doWithClient(ctx context.Context, client *http.Client, retry bool, build func() (*http.Request, error)) (*http.Response, error) {
	if client == nil {
		client = http.DefaultClient
	}
	attempts := 1
	if retry {
		attempts = gcsMaxAttempts
	}
	var lastErr error
	for attempt := 1; attempt <= attempts; attempt++ {
		request, err := build()
		if err != nil {
			return nil, err
		}
		token, err := c.token(ctx)
		if err != nil {
			return nil, err
		}
		request.Header.Set("Authorization", "Bearer "+token)
		response, err := client.Do(request)
		if err != nil {
			lastErr = err
			if attempt < attempts {
				if waitErr := waitRetry(ctx, attempt); waitErr != nil {
					return nil, waitErr
				}
				continue
			}
			return nil, err
		}
		if retry && transientStatus(response.StatusCode) && attempt < attempts {
			_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4<<10))
			response.Body.Close()
			if waitErr := waitRetry(ctx, attempt); waitErr != nil {
				return nil, waitErr
			}
			continue
		}
		return response, nil
	}
	return nil, lastErr
}

func responseError(response *http.Response, action string) error {
	body, _ := io.ReadAll(io.LimitReader(response.Body, 4<<10))
	response.Body.Close()
	return fmt.Errorf("%s: %s: %s", action, response.Status, strings.TrimSpace(string(body)))
}

func (c *gcsClient) listNewestDump(ctx context.Context) (string, error) {
	base := strings.TrimRight(c.baseURL, "/") + "/storage/v1/b/" + url.PathEscape(c.bucket) + "/o?"
	pageToken := ""
	newestName := ""
	var newestTime int64
	seenTokens := make(map[string]bool)
	pages := 0
	for {
		pages++
		if pages > gcsListMaxPages {
			return "", fmt.Errorf("list backups: exceeded %d pages", gcsListMaxPages)
		}
		params := url.Values{}
		params.Set("prefix", "vera-")
		params.Set("fields", "items(name,updated),nextPageToken")
		if pageToken != "" {
			params.Set("pageToken", pageToken)
		}
		endpoint := base + params.Encode()
		response, err := c.do(ctx, true, func() (*http.Request, error) {
			return http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		})
		if err != nil {
			return "", fmt.Errorf("list backups: %w", err)
		}
		if response.StatusCode != http.StatusOK {
			return "", responseError(response, "list backups")
		}
		data, readErr := io.ReadAll(io.LimitReader(response.Body, gcsListMaxBytes+1))
		response.Body.Close()
		if readErr != nil {
			return "", fmt.Errorf("list backups: %w", readErr)
		}
		if len(data) > gcsListMaxBytes {
			return "", fmt.Errorf("list backups: response exceeds %d bytes", gcsListMaxBytes)
		}
		var listing struct {
			Items []struct {
				Name    string `json:"name"`
				Updated string `json:"updated"`
			} `json:"items"`
			NextPageToken string `json:"nextPageToken"`
		}
		if err := json.Unmarshal(data, &listing); err != nil {
			return "", fmt.Errorf("list backups: %w", err)
		}
		for _, item := range listing.Items {
			if !strings.HasSuffix(item.Name, ".dump") {
				continue
			}
			updated, err := time.Parse(time.RFC3339Nano, item.Updated)
			if err != nil {
				continue
			}
			if timestamp := updated.UnixNano(); timestamp > newestTime {
				newestTime = timestamp
				newestName = item.Name
			}
		}
		if listing.NextPageToken == "" {
			break
		}
		if seenTokens[listing.NextPageToken] {
			return "", fmt.Errorf("list backups: repeated page token %q", listing.NextPageToken)
		}
		seenTokens[listing.NextPageToken] = true
		pageToken = listing.NextPageToken
	}
	if newestName == "" {
		return "", fmt.Errorf("no backups available")
	}
	return newestName, nil
}

func (c *gcsClient) download(ctx context.Context) (string, io.ReadCloser, int64, error) {
	name, err := c.listNewestDump(ctx)
	if err != nil {
		return "", nil, 0, err
	}
	endpoint := strings.TrimRight(c.baseURL, "/") + "/download/storage/v1/b/" +
		url.PathEscape(c.bucket) + "/o/" + url.PathEscape(name) + "?alt=media"
	response, err := c.do(ctx, true, func() (*http.Request, error) {
		return http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	})
	if err != nil {
		return "", nil, 0, fmt.Errorf("open newest dump: %w", err)
	}
	if response.StatusCode != http.StatusOK {
		return "", nil, 0, responseError(response, "open newest dump")
	}
	size := response.ContentLength
	if size > maxBackupDownload {
		response.Body.Close()
		return "", nil, 0, fmt.Errorf("newest dump exceeds 512MB")
	}
	if size < 0 {
		size = -1
	}
	return name, response.Body, size, nil
}

func (c *gcsClient) uploadHTTPClient() *http.Client {
	base := c.httpClient
	if base == nil {
		base = http.DefaultClient
	}
	return &http.Client{
		Transport:     base.Transport,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Jar:           base.Jar,
		Timeout:       base.Timeout,
	}
}

func (c *gcsClient) abortUploadSession(client *http.Client, location string) {
	cleanupCtx, cancel := context.WithTimeout(context.Background(), gcsCleanupTimeout)
	defer cancel()
	response, err := c.doWithClient(cleanupCtx, client, false, func() (*http.Request, error) {
		return http.NewRequestWithContext(cleanupCtx, http.MethodDelete, location, nil)
	})
	if err != nil {
		return
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4<<10))
	response.Body.Close()
}

func parseUploadRange(header string) (int64, error) {
	value := strings.TrimSpace(header)
	if value == "" {
		return 0, nil
	}
	if !strings.HasPrefix(value, "bytes=0-") {
		return 0, fmt.Errorf("upload snapshot: invalid range %q", header)
	}
	digits := strings.TrimPrefix(value, "bytes=0-")
	if digits == "" {
		return 0, fmt.Errorf("upload snapshot: invalid range %q", header)
	}
	for i := 0; i < len(digits); i++ {
		if digits[i] < '0' || digits[i] > '9' {
			return 0, fmt.Errorf("upload snapshot: invalid range %q", header)
		}
	}
	last, err := strconv.ParseInt(digits, 10, 64)
	if err != nil || last < 0 {
		return 0, fmt.Errorf("upload snapshot: invalid range %q", header)
	}
	return last + 1, nil
}

func (c *gcsClient) uploadChunk(ctx context.Context, client *http.Client, location string, chunk []byte, chunkStart, chunkEnd, total int64, final bool, contentType string) error {
	next := chunkStart
	maxCommitted := chunkStart
	noProgress := 0
	for attempt := 1; attempt <= gcsUploadMaxAttempts; attempt++ {
		sendStart := next
		contentRange := fmt.Sprintf("bytes */%d", total)
		contentLength := int64(0)
		var requestBody io.Reader
		if sendStart < chunkEnd {
			requestBody = bytes.NewReader(chunk[sendStart-chunkStart : chunkEnd-chunkStart])
			contentLength = chunkEnd - sendStart
			contentRange = fmt.Sprintf("bytes %d-%d/%d", sendStart, chunkEnd-1, total)
		}
		response, err := c.doWithClient(ctx, client, false, func() (*http.Request, error) {
			request, err := http.NewRequestWithContext(ctx, http.MethodPut, location, requestBody)
			if err != nil {
				return nil, err
			}
			request.ContentLength = contentLength
			request.Header.Set("Content-Type", contentType)
			request.Header.Set("Content-Range", contentRange)
			return request, nil
		})
		if err != nil {
			if ctx.Err() != nil || attempt == gcsUploadMaxAttempts {
				return fmt.Errorf("upload snapshot: %w", err)
			}
			if waitErr := waitRetry(ctx, attempt); waitErr != nil {
				return fmt.Errorf("upload snapshot: %w", waitErr)
			}
			continue
		}
		status := response.StatusCode
		switch {
		case status == http.StatusOK || status == http.StatusCreated:
			_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4<<10))
			response.Body.Close()
			if !final {
				return fmt.Errorf("upload snapshot: server completed non-final chunk %d-%d with %s", chunkStart, chunkEnd-1, response.Status)
			}
			return nil
		case status == http.StatusPermanentRedirect:
			rangeHeader := response.Header.Get("Range")
			committed, parseErr := parseUploadRange(rangeHeader)
			_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4<<10))
			response.Body.Close()
			if parseErr != nil {
				return parseErr
			}
			if committed < chunkStart || committed > chunkEnd {
				return fmt.Errorf("upload snapshot: resume range %q commits %d outside chunk %d-%d", rangeHeader, committed, chunkStart, chunkEnd)
			}
			next = committed
			if committed > maxCommitted {
				maxCommitted = committed
				noProgress = 0
			} else {
				noProgress++
			}
			if committed == chunkEnd && !final {
				return nil
			}
			if noProgress >= gcsUploadNoProgressLimit {
				return fmt.Errorf("upload snapshot: no progress after %d attempts at chunk %d-%d", noProgress, chunkStart, chunkEnd-1)
			}
			if attempt == gcsUploadMaxAttempts {
				return fmt.Errorf("upload snapshot: chunk %d-%d incomplete after %d attempts", chunkStart, chunkEnd-1, attempt)
			}
			if waitErr := waitRetry(ctx, attempt); waitErr != nil {
				return fmt.Errorf("upload snapshot: %w", waitErr)
			}
			continue
		case transientStatus(status):
			body, _ := io.ReadAll(io.LimitReader(response.Body, 4<<10))
			response.Body.Close()
			if attempt == gcsUploadMaxAttempts {
				return fmt.Errorf("upload snapshot: %s: %s", response.Status, strings.TrimSpace(string(body)))
			}
			if waitErr := waitRetry(ctx, attempt); waitErr != nil {
				return fmt.Errorf("upload snapshot: %w", waitErr)
			}
			continue
		default:
			return responseError(response, "upload snapshot")
		}
	}
	return fmt.Errorf("upload snapshot: chunk %d-%d failed", chunkStart, chunkEnd-1)
}

func (c *gcsClient) upload(ctx context.Context, name string, body io.Reader, size int64, contentType ...string) error {
	if err := validateUploadSize(size); err != nil {
		return err
	}
	mime := "application/octet-stream"
	if len(contentType) > 0 && strings.TrimSpace(contentType[0]) != "" {
		mime = strings.TrimSpace(contentType[0])
	}
	if body == nil {
		body = bytes.NewReader(nil)
	}
	var probe [1]byte
	if size == 0 {
		if n, err := io.ReadFull(body, probe[:]); n > 0 {
			return fmt.Errorf("upload snapshot: reader exceeds declared size %d", size)
		} else if err != nil && err != io.EOF {
			return fmt.Errorf("upload snapshot: read body: %w", err)
		}
	}
	uploadClient := c.uploadHTTPClient()
	endpoint := strings.TrimRight(c.baseURL, "/") + "/upload/storage/v1/b/" +
		url.PathEscape(c.bucket) + "/o?uploadType=resumable&name=" + url.QueryEscape(name)
	response, err := c.doWithClient(ctx, uploadClient, true, func() (*http.Request, error) {
		request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, nil)
		if err != nil {
			return nil, err
		}
		request.Header.Set("X-Upload-Content-Type", mime)
		request.Header.Set("X-Upload-Content-Length", strconv.FormatInt(size, 10))
		return request, nil
	})
	if err != nil {
		return fmt.Errorf("start snapshot upload: %w", err)
	}
	if response.StatusCode != http.StatusOK && response.StatusCode != http.StatusCreated {
		return responseError(response, "start snapshot upload")
	}
	location := response.Header.Get("Location")
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4<<10))
	response.Body.Close()
	if location == "" {
		return fmt.Errorf("start snapshot upload: missing session location")
	}
	if parsed, err := url.Parse(location); err == nil && !parsed.IsAbs() {
		base, baseErr := url.Parse(strings.TrimRight(c.baseURL, "/") + "/")
		if baseErr == nil {
			location = base.ResolveReference(parsed).String()
		}
	}
	completed := false
	defer func() {
		if !completed {
			c.abortUploadSession(uploadClient, location)
		}
	}()
	if size == 0 {
		if err := c.uploadChunk(ctx, uploadClient, location, nil, 0, 0, 0, true, mime); err != nil {
			return err
		}
		completed = true
		return nil
	}
	buffer := make([]byte, gcsChunkSize)
	offset := int64(0)
	for offset < size {
		remaining := size - offset
		chunkSize := int64(len(buffer))
		if remaining < chunkSize {
			chunkSize = remaining
		}
		chunk := buffer[:chunkSize]
		n, err := io.ReadFull(body, chunk)
		if err != nil {
			return fmt.Errorf("upload snapshot: expected %d bytes, read %d: %w", size, offset+int64(n), err)
		}
		chunkEnd := offset + int64(n)
		final := chunkEnd >= size
		if final {
			if extra, probeErr := io.ReadFull(body, probe[:]); extra > 0 {
				return fmt.Errorf("upload snapshot: reader exceeds declared size %d", size)
			} else if probeErr != nil && probeErr != io.EOF {
				return fmt.Errorf("upload snapshot: read body: %w", probeErr)
			}
		}
		if err := c.uploadChunk(ctx, uploadClient, location, chunk, offset, chunkEnd, size, final, mime); err != nil {
			return err
		}
		offset = chunkEnd
	}
	completed = true
	return nil
}

type backupCapReader struct {
	reader io.Reader
	limit  int64
	read   int64
	err    error
}

func (r *backupCapReader) Read(p []byte) (int, error) {
	if r.err != nil {
		return 0, r.err
	}
	if r.limit >= 0 && r.read >= r.limit {
		var probe [1]byte
		n, err := r.reader.Read(probe[:])
		if n > 0 {
			r.err = errBackupTooLarge
			return 0, r.err
		}
		return 0, err
	}
	if r.limit >= 0 {
		if remaining := r.limit - r.read; int64(len(p)) > remaining {
			p = p[:remaining]
		}
	}
	n, err := r.reader.Read(p)
	r.read += int64(n)
	return n, err
}

func streamBackupDownload(context echo.Context, name string, body io.Reader, size, limit int64) error {
	capLimit := size
	if capLimit < 0 || capLimit > limit {
		capLimit = limit
	}
	response := context.Response()
	response.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename=%q`, filepath.Base(name)))
	response.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	response.Header().Set("Content-Type", "application/octet-stream")
	response.WriteHeader(http.StatusOK)
	written, err := io.Copy(response, &backupCapReader{reader: body, limit: capLimit})
	if err != nil || written != size {
		panic(http.ErrAbortHandler)
	}
	return nil
}

func stageBackupDownload(context echo.Context, name string, body io.Reader, limit int64) error {
	temp, err := os.CreateTemp("", "vera-backup-*.dump")
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "prepare backup download"})
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	defer temp.Close()
	copied, copyErr := io.Copy(temp, io.LimitReader(body, limit+1))
	if copyErr != nil {
		return context.JSON(http.StatusBadGateway, map[string]string{"error": "read backup from storage"})
	}
	if copied > limit {
		return context.JSON(http.StatusBadGateway, map[string]string{"error": "newest dump exceeds 512MB"})
	}
	if _, err := temp.Seek(0, io.SeekStart); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read staged backup"})
	}
	response := context.Response()
	response.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename=%q`, filepath.Base(name)))
	response.Header().Set("Content-Length", strconv.FormatInt(copied, 10))
	response.Header().Set("Content-Type", "application/octet-stream")
	response.WriteHeader(http.StatusOK)
	if written, err := io.Copy(response, temp); err != nil || written != copied {
		panic(http.ErrAbortHandler)
	}
	return nil
}

func writeBackupDownload(context echo.Context, name string, body io.Reader, size, limit int64) error {
	if size > limit {
		return context.JSON(http.StatusBadGateway, map[string]string{"error": "newest dump exceeds 512MB"})
	}
	if size < 0 {
		return stageBackupDownload(context, name, body, limit)
	}
	return streamBackupDownload(context, name, body, size, limit)
}

func platformTokenMatch(provided, expected string) bool {
	if expected == "" || provided == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(expected)) == 1
}

func (s *Server) platformTokenOrEnv() string {
	if token := strings.TrimSpace(s.platformOperatorToken); token != "" {
		return token
	}
	return strings.TrimSpace(os.Getenv("VERA_PLATFORM_OPERATOR_TOKEN"))
}

func (s *Server) requirePlatformOperator(next echo.HandlerFunc) echo.HandlerFunc {
	return func(context echo.Context) error {
		expected := s.platformTokenOrEnv()
		if expected == "" || !platformTokenMatch(context.Request().Header.Get("X-Vera-Platform-Token"), expected) {
			return context.JSON(http.StatusForbidden, map[string]string{
				"error": "platform operator token is required",
				"code":  "platform_operator_required",
			})
		}
		return next(context)
	}
}

func (s *Server) requireGlobalBackupAccess(context echo.Context) (bool, error) {
	if expected := s.platformTokenOrEnv(); expected != "" {
		if !platformTokenMatch(context.Request().Header.Get("X-Vera-Platform-Token"), expected) {
			return false, context.JSON(http.StatusForbidden, map[string]string{
				"error": "platform operator token is required",
				"code":  "platform_operator_required",
			})
		}
		return true, nil
	}
	requestContext := context.Request().Context()
	org, err := s.database.RequireOrg(requestContext)
	if err != nil {
		return false, context.JSON(http.StatusForbidden, map[string]string{
			"error": "global backups are unavailable in a multi-tenant database",
			"code":  "global_backup_forbidden",
		})
	}
	orgCount, err := s.database.CountOrganizations(requestContext)
	if err != nil {
		return false, context.JSON(http.StatusInternalServerError, map[string]string{"error": "count organizations"})
	}
	legacy, err := s.database.IsLegacyOrganization(requestContext, org.ID)
	if err != nil {
		return false, context.JSON(http.StatusInternalServerError, map[string]string{"error": "check legacy organization"})
	}
	if orgCount != 1 || !legacy {
		return false, context.JSON(http.StatusForbidden, map[string]string{
			"error": "global backups are unavailable in a multi-tenant database",
			"code":  "global_backup_forbidden",
		})
	}
	return true, nil
}

func (s *Server) downloadBackup(context echo.Context) error {
	if allowed, err := s.requireGlobalBackupAccess(context); !allowed {
		return err
	}
	source := s.backups
	if source == nil {
		if bucket := os.Getenv("VERA_BACKUP_BUCKET"); bucket != "" {
			source = &gcsBackupSource{server: s, bucket: bucket}
		} else {
			source = &dirBackupSource{dir: s.backupDirOrDefault()}
		}
	}
	name, body, size, err := source.latest(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "no backups available yet"})
	}
	defer body.Close()
	if size > maxBackupDownload {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "no backups available yet"})
	}
	return writeBackupDownload(context, name, body, size, maxBackupDownload)
}
