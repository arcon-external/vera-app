package apiclient

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestOpenDownloadStreamsBodyAndFilename(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Disposition", `attachment; filename="vera-dump.bin"`)
		_, _ = writer.Write([]byte("streamed-dump-body"))
	})
	filename, size, body, err := client.OpenDownload("/v1/admin/backup/latest", "fallback.dump")
	if err != nil {
		t.Fatalf("OpenDownload: %v", err)
	}
	defer body.Close()
	data, err := io.ReadAll(body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if filename != "vera-dump.bin" {
		t.Errorf("filename = %q; want vera-dump.bin", filename)
	}
	if size != int64(len(data)) || string(data) != "streamed-dump-body" {
		t.Errorf("body = %q size=%d; want streamed body", data, size)
	}
}

func TestOpenDownloadSurfacesStatusErrors(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusUnauthorized)
	})
	if _, _, _, err := client.OpenDownload("/v1/admin/backup/latest", "fallback.dump"); err == nil || !strings.Contains(err.Error(), "signed out") {
		t.Fatalf("OpenDownload error = %v; want signed-out error", err)
	}
}

func TestUploadFileStreamsMultipart(t *testing.T) {
	payload := bytes.Repeat([]byte("upload-stream-"), 1024)
	var received []byte
	var receivedName string
	var receivedFilename string
	client, seen := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		if !strings.HasPrefix(request.Header.Get("Content-Type"), "multipart/form-data;") {
			t.Errorf("Content-Type = %q; want multipart form", request.Header.Get("Content-Type"))
		}
		if err := request.ParseMultipartForm(1 << 20); err != nil {
			t.Errorf("ParseMultipartForm: %v", err)
			writer.WriteHeader(http.StatusBadRequest)
			return
		}
		file, header, err := request.FormFile("dump")
		if err != nil {
			t.Errorf("FormFile: %v", err)
			writer.WriteHeader(http.StatusBadRequest)
			return
		}
		defer file.Close()
		received, _ = io.ReadAll(file)
		receivedName = "dump"
		receivedFilename = header.Filename
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"safetySnapshot":"snap","quotations":3,"revisions":4}`))
	})
	var response struct {
		SafetySnapshot string `json:"safetySnapshot"`
		Quotations     int    `json:"quotations"`
		Revisions      int    `json:"revisions"`
	}
	if err := client.UploadFile("/v1/admin/backup/restore", "dump", "restore.dump", bytes.NewReader(payload), int64(len(payload)), &response); err != nil {
		t.Fatalf("UploadFile: %v", err)
	}
	if !bytes.Equal(received, payload) {
		t.Errorf("server received %d bytes; want %d", len(received), len(payload))
	}
	if receivedName != "dump" || receivedFilename != "restore.dump" {
		t.Errorf("field = %q filename = %q; want dump/restore.dump", receivedName, receivedFilename)
	}
	raw, _ := json.Marshal(response)
	if string(raw) != `{"safetySnapshot":"snap","quotations":3,"revisions":4}` {
		t.Errorf("decoded response = %s", raw)
	}
	if len(*seen) != 1 || (*seen)[0].Header.Get("Authorization") != "Bearer test-token" {
		t.Errorf("request auth was not sent: %+v", *seen)
	}
}
