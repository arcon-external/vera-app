package report

import (
	"bytes"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestRenderConcurrentUsesIsolatedFontInstances(t *testing.T) {
	snapshot := sampleReport()
	fonts := os.DirFS("../../assets")
	if _, err := Render(snapshot, fonts); err != nil {
		t.Fatalf("warm render: %v", err)
	}
	const workers = 8
	results := make([][]byte, workers)
	errs := make([]error, workers)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for index := 0; index < workers; index++ {
		wg.Add(1)
		go func(worker int) {
			defer wg.Done()
			<-start
			results[worker], errs[worker] = Render(snapshot, fonts)
		}(index)
	}
	close(start)
	wg.Wait()
	for index := 0; index < workers; index++ {
		if errs[index] != nil {
			t.Fatalf("concurrent render %d: %v", index, errs[index])
		}
		if !bytes.HasPrefix(results[index], []byte("%PDF")) {
			t.Fatalf("concurrent render %d did not produce a PDF", index)
		}
		if !bytes.Equal(results[index], results[0]) {
			t.Fatalf("concurrent render %d differs from render 0", index)
		}
	}
}

func TestLoadFacesReadsDirFSSameSizeRewrite(t *testing.T) {
	medium, err := os.ReadFile("../../assets/inter-medium.ttf")
	if err != nil {
		t.Fatalf("read medium font: %v", err)
	}
	regular, err := os.ReadFile("../../assets/inter-regular.ttf")
	if err != nil {
		t.Fatalf("read regular font: %v", err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, RegularFont), medium, 0o644); err != nil {
		t.Fatalf("write regular font: %v", err)
	}
	boldPath := filepath.Join(dir, BoldFont)
	if err := os.WriteFile(boldPath, medium, 0o644); err != nil {
		t.Fatalf("write bold font: %v", err)
	}
	info, err := os.Stat(boldPath)
	if err != nil {
		t.Fatalf("stat bold font: %v", err)
	}
	first, err := loadFaces(os.DirFS(dir))
	if err != nil {
		t.Fatalf("load first faces: %v", err)
	}
	if !bytes.Equal(first.boldData, medium) {
		t.Fatalf("first bold data does not match the initial font bytes")
	}
	rewritten := make([]byte, len(medium))
	copy(rewritten, regular)
	if err := os.WriteFile(boldPath, rewritten, 0o644); err != nil {
		t.Fatalf("rewrite bold font: %v", err)
	}
	if err := os.Chtimes(boldPath, info.ModTime(), info.ModTime()); err != nil {
		t.Fatalf("restore bold font modtime: %v", err)
	}
	second, err := loadFaces(os.DirFS(dir))
	if err != nil {
		t.Fatalf("load second faces: %v", err)
	}
	if !bytes.Equal(second.boldData, rewritten) {
		t.Fatalf("loadFaces returned stale bold font bytes after a same-size rewrite")
	}
	if first.regular == second.regular || first.bold == second.bold {
		t.Fatalf("loadFaces reused parsed TrueTypeFont instances across renders")
	}
}
