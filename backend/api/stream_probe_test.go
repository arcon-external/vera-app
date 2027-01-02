package api

import (
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"testing"

	"github.com/labstack/echo/v4"
)

type countingResponseWriter struct {
	header http.Header
	status int
	bytes  int64
}

func newCountingResponseWriter() *countingResponseWriter {
	return &countingResponseWriter{header: make(http.Header)}
}

func (w *countingResponseWriter) Header() http.Header {
	return w.header
}

func (w *countingResponseWriter) WriteHeader(status int) {
	w.status = status
}

func (w *countingResponseWriter) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	w.bytes += int64(len(p))
	return len(p), nil
}

type zeroReader struct{}

func (zeroReader) Read(p []byte) (int, error) {
	for index := range p {
		p[index] = 0
	}
	return len(p), nil
}

func writeLargeDump(t *testing.T, dir, name string, size int64) {
	t.Helper()
	path := filepath.Join(dir, name)
	file, err := os.Create(path)
	if err != nil {
		t.Fatalf("create large dump: %v", err)
	}
	if _, err := file.Write(restoreDumpMagic); err != nil {
		file.Close()
		t.Fatalf("write dump magic: %v", err)
	}
	if _, err := file.Seek(size-1, io.SeekStart); err != nil {
		file.Close()
		t.Fatalf("seek dump size: %v", err)
	}
	if _, err := file.Write([]byte{0}); err != nil {
		file.Close()
		t.Fatalf("write dump tail: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close dump: %v", err)
	}
}

func TestDownloadBackupStreams64MiBWithoutBuffering(t *testing.T) {
	const size = 64 << 20
	dir := t.TempDir()
	name := "vera-20260101-000000.dump"
	writeLargeDump(t, dir, name, size)
	database := openTestDatabaseStore(t, "vera_api_stream_probe")
	server := &Server{backupDir: dir, database: database}
	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	request = request.WithContext(testOrgCtx(t, database))
	writer := newCountingResponseWriter()
	context := echo.New().NewContext(request, writer)
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	if err := server.downloadBackup(context); err != nil {
		t.Fatalf("downloadBackup: %v", err)
	}
	runtime.ReadMemStats(&after)
	totalAllocDelta := int64(after.TotalAlloc) - int64(before.TotalAlloc)
	if writer.status != http.StatusOK {
		t.Fatalf("status = %d; want 200", writer.status)
	}
	if writer.bytes != size {
		t.Fatalf("streamed bytes = %d; want %d", writer.bytes, size)
	}
	if got := writer.Header().Get("Content-Length"); got != strconv.FormatInt(size, 10) {
		t.Errorf("Content-Length = %q; want %d", got, size)
	}
	if totalAllocDelta > 8<<20 {
		t.Errorf("64MiB download allocated %d bytes; want under 8MiB", totalAllocDelta)
	}
	t.Logf("64MiB backup download: totalAllocDelta=%d heapAllocAfter=%d", totalAllocDelta, after.HeapAlloc)
}

func TestStageRestoreUploadStreams64MiBWithoutBuffering(t *testing.T) {
	const size = 64 << 20
	reader, writer := io.Pipe()
	multipartWriter := multipart.NewWriter(writer)
	contentType := multipartWriter.FormDataContentType()
	writeDone := make(chan error, 1)
	go func() {
		part, err := multipartWriter.CreateFormFile("dump", "restore.dump")
		if err == nil {
			_, err = part.Write(restoreDumpMagic)
		}
		if err == nil {
			_, err = io.CopyN(part, zeroReader{}, size-int64(len(restoreDumpMagic)))
		}
		if closeErr := multipartWriter.Close(); err == nil {
			err = closeErr
		}
		_ = writer.CloseWithError(err)
		writeDone <- err
	}()
	request := &http.Request{
		Method: http.MethodPost,
		Header: http.Header{"Content-Type": []string{contentType}},
		Body:   reader,
	}
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	path, err := stageRestoreUpload(request)
	runtime.ReadMemStats(&after)
	if err != nil {
		_ = reader.Close()
		<-writeDone
		t.Fatalf("stageRestoreUpload: %v", err)
	}
	_ = reader.Close()
	<-writeDone
	defer os.Remove(path)
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat staged upload: %v", err)
	}
	if info.Size() != size {
		t.Fatalf("staged size = %d; want %d", info.Size(), size)
	}
	totalAllocDelta := int64(after.TotalAlloc) - int64(before.TotalAlloc)
	if totalAllocDelta > 16<<20 {
		t.Errorf("64MiB restore staging allocated %d bytes; want under 16MiB", totalAllocDelta)
	}
	t.Logf("64MiB restore upload staging: totalAllocDelta=%d heapAllocAfter=%d file=%s", totalAllocDelta, after.HeapAlloc, fmt.Sprintf("%d bytes", info.Size()))
}
