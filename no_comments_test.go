package main_test

import (
	"bytes"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var allowedGoDirective = regexp.MustCompile(`^//go:(build|embed|generate|noinline|linkname|nosplit)\b`)

func trackedFiles(t *testing.T) []string {
	t.Helper()
	out, err := exec.Command("git", "ls-files", "--cached", "--others", "--exclude-standard").Output()
	if err != nil {
		t.Fatalf("git ls-files: %v", err)
	}
	seen := make(map[string]struct{})
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	res := make([]string, 0, len(lines))
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if l == "" {
			continue
		}
		if _, dup := seen[l]; dup {
			continue
		}
		seen[l] = struct{}{}
		res = append(res, l)
	}
	return res
}

func skipCommentCheck(p string) bool {
	return strings.HasPrefix(p, "frontend/wailsjs/") ||
		strings.HasPrefix(p, "frontend/dist/") ||
		strings.HasPrefix(p, "vendor/") ||
		strings.Contains(p, "node_modules/")
}

func checkGoComments(path string, src []byte) []string {
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, path, src, parser.ParseComments)
	if err != nil {
		return []string{path + ": parse error: " + err.Error()}
	}
	var bad []string
	for _, cg := range file.Comments {
		for _, c := range cg.List {
			if allowedGoDirective.MatchString(c.Text) {
				continue
			}
			pos := fset.Position(c.Pos())
			bad = append(bad, pos.String()+": "+firstLine(c.Text))
		}
	}
	return bad
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return s[:i]
	}
	return s
}

func checkCSSComments(path string, src []byte) []string {
	var bad []string
	s := string(src)
	inStr := byte(0)
	line := 1
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if ch == '\n' {
			line++
			continue
		}
		if inStr != 0 {
			if ch == '\\' && i+1 < len(s) {
				if s[i+1] == '\n' {
					line++
				}
				i++
				continue
			}
			if ch == inStr {
				inStr = 0
			}
			continue
		}
		if ch == '\'' || ch == '"' {
			inStr = ch
			continue
		}
		if ch == '/' && i+1 < len(s) && s[i+1] == '*' {
			bad = append(bad, formatLoc(path, line, "/* ... */"))
			i += 2
			for i+1 < len(s) && !(s[i] == '*' && s[i+1] == '/') {
				if s[i] == '\n' {
					line++
				}
				i++
			}
			i++
		}
	}
	return bad
}

func checkHTMLComments(path string, src []byte) []string {
	var bad []string
	s := string(src)
	line := 1
	lower := strings.ToLower(s)
	for i := 0; i < len(s); i++ {
		if s[i] == '\n' {
			line++
			continue
		}
		if strings.HasPrefix(s[i:], "<!--") {
			bad = append(bad, formatLoc(path, line, "<!-- ... -->"))
			end := strings.Index(s[i+4:], "-->")
			if end < 0 {
				break
			}
			line += strings.Count(s[i:i+4+end], "\n")
			i += 4 + end + 2
			continue
		}
		if strings.HasPrefix(s[i:], "{{/*") || strings.HasPrefix(s[i:], "{{- /*") {
			bad = append(bad, formatLoc(path, line, "{{/* ... */}}"))
			end := strings.Index(s[i:], "*/")
			if end < 0 {
				break
			}
			line += strings.Count(s[i:i+end], "\n")
			i += end + 1
			continue
		}
		if strings.HasPrefix(lower[i:], "<style") {
			gt := strings.IndexByte(s[i:], '>')
			if gt >= 0 {
				bodyStart := i + gt + 1
				closeIdx := strings.Index(lower[bodyStart:], "</style>")
				if closeIdx >= 0 {
					line += strings.Count(s[i:bodyStart], "\n")
					for _, msg := range checkCSSComments(path, []byte(s[bodyStart:bodyStart+closeIdx])) {
						bad = append(bad, msg+" (inline style)")
					}
					line += strings.Count(s[bodyStart:bodyStart+closeIdx], "\n")
					i = bodyStart + closeIdx + len("</style>") - 1
					continue
				}
			}
		}
		if strings.HasPrefix(lower[i:], "<script") {
			gt := strings.IndexByte(s[i:], '>')
			if gt >= 0 {
				bodyStart := i + gt + 1
				closeIdx := strings.Index(lower[bodyStart:], "</script>")
				if closeIdx >= 0 {
					line += strings.Count(s[i:bodyStart], "\n")
					bad = append(bad, checkInlineJSComments(path, line, s[bodyStart:bodyStart+closeIdx])...)
					line += strings.Count(s[bodyStart:bodyStart+closeIdx], "\n")
					i = bodyStart + closeIdx + len("</script>") - 1
					continue
				}
			}
		}
	}
	return bad
}

func checkInlineJSComments(path string, startLine int, s string) []string {
	var bad []string
	line := startLine
	inStr := byte(0)
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if ch == '\n' {
			line++
			continue
		}
		if inStr != 0 {
			if ch == '\\' && i+1 < len(s) {
				if s[i+1] == '\n' {
					line++
				}
				i++
				continue
			}
			if ch == inStr {
				inStr = 0
			}
			continue
		}
		if ch == '\'' || ch == '"' || ch == '`' {
			inStr = ch
			continue
		}
		if ch == '/' && i+1 < len(s) && s[i+1] == '/' {
			bad = append(bad, formatLoc(path, line, "// (inline script)"))
			for i < len(s) && s[i] != '\n' {
				i++
			}
			line++
			continue
		}
		if ch == '/' && i+1 < len(s) && s[i+1] == '*' {
			bad = append(bad, formatLoc(path, line, "/* */ (inline script)"))
			i += 2
			for i+1 < len(s) && !(s[i] == '*' && s[i+1] == '/') {
				if s[i] == '\n' {
					line++
				}
				i++
			}
			i++
		}
	}
	return bad
}

func checkJSONCComments(path string, src []byte) []string {
	var bad []string
	s := string(src)
	inStr := false
	line := 1
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if ch == '\n' {
			line++
			continue
		}
		if inStr {
			if ch == '\\' && i+1 < len(s) {
				i++
				continue
			}
			if ch == '"' {
				inStr = false
			}
			continue
		}
		if ch == '"' {
			inStr = true
			continue
		}
		if ch == '/' && i+1 < len(s) && (s[i+1] == '/' || s[i+1] == '*') {
			bad = append(bad, formatLoc(path, line, "JSONC comment"))
			if s[i+1] == '/' {
				for i < len(s) && s[i] != '\n' {
					i++
				}
				line++
			} else {
				i += 2
				for i+1 < len(s) && !(s[i] == '*' && s[i+1] == '/') {
					if s[i] == '\n' {
						line++
					}
					i++
				}
				i++
			}
		}
	}
	return bad
}

func checkSQLComments(path string, src []byte) []string {
	var bad []string
	s := string(src)
	inSingle := false
	inDouble := false
	line := 1
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if ch == '\n' {
			line++
			continue
		}
		if inSingle {
			if ch == '\'' {
				if i+1 < len(s) && s[i+1] == '\'' {
					i++
				} else {
					inSingle = false
				}
			}
			continue
		}
		if inDouble {
			if ch == '"' {
				if i+1 < len(s) && s[i+1] == '"' {
					i++
				} else {
					inDouble = false
				}
			}
			continue
		}
		if ch == '\'' {
			inSingle = true
			continue
		}
		if ch == '"' {
			inDouble = true
			continue
		}
		if ch == '-' && i+1 < len(s) && s[i+1] == '-' {
			bad = append(bad, formatLoc(path, line, "-- comment"))
			for i < len(s) && s[i] != '\n' {
				i++
			}
			line++
			continue
		}
		if ch == '/' && i+1 < len(s) && s[i+1] == '*' {
			bad = append(bad, formatLoc(path, line, "/* ... */"))
			i += 2
			depth := 1
			for i+1 < len(s) && depth > 0 {
				if s[i] == '\n' {
					line++
				}
				if s[i] == '/' && s[i+1] == '*' {
					depth++
					i++
				} else if s[i] == '*' && s[i+1] == '/' {
					depth--
					i++
				}
				i++
			}
			i--
		}
	}
	return bad
}

func checkPythonComments(path string, src []byte) []string {
	var bad []string
	lines := bytes.Split(src, []byte("\n"))
	inTriple := ""
	for idx, raw := range lines {
		line := string(raw)
		if idx == 0 && strings.HasPrefix(line, "#!") {
			continue
		}
		inSingle := false
		inDouble := false
		escaped := false
		for i := 0; i < len(line); i++ {
			if inTriple != "" {
				if strings.HasPrefix(line[i:], inTriple) {
					i += 2
					inTriple = ""
				}
				continue
			}
			ch := line[i]
			if escaped {
				escaped = false
				continue
			}
			if ch == '\\' {
				escaped = true
				continue
			}
			if !inSingle && !inDouble {
				if strings.HasPrefix(line[i:], `"""`) {
					inTriple = `"""`
					i += 2
					continue
				}
				if strings.HasPrefix(line[i:], `'''`) {
					inTriple = `'''`
					i += 2
					continue
				}
			}
			if ch == '\'' && !inDouble {
				inSingle = !inSingle
				continue
			}
			if ch == '"' && !inSingle {
				inDouble = !inDouble
				continue
			}
			if ch == '#' && !inSingle && !inDouble {
				bad = append(bad, formatLoc(path, idx+1, firstLine(line[i:])))
				break
			}
		}
	}
	return bad
}

func checkShellComments(path string, src []byte) []string {
	var bad []string
	lines := bytes.Split(src, []byte("\n"))
	var heredocStack []string
	heredocFirstLine := false
	for idx, raw := range lines {
		line := string(raw)
		if len(heredocStack) > 0 {
			if heredocFirstLine && strings.HasPrefix(line, "#!") {
				heredocFirstLine = false
				continue
			}
			heredocFirstLine = false
			if strings.TrimSpace(line) == heredocStack[len(heredocStack)-1] {
				heredocStack = heredocStack[:len(heredocStack)-1]
				continue
			}
		}
		if idx == 0 && strings.HasPrefix(line, "#!") {
			continue
		}
		inSingle := false
		inDouble := false
		escaped := false
		for i := 0; i < len(line); i++ {
			ch := line[i]
			if escaped {
				escaped = false
				continue
			}
			if ch == '\\' && !inSingle {
				escaped = true
				continue
			}
			if ch == '\'' && !inDouble {
				inSingle = !inSingle
				continue
			}
			if ch == '"' && !inSingle {
				inDouble = !inDouble
				continue
			}
			if !inSingle && !inDouble && ch == '<' && i+1 < len(line) && line[i+1] == '<' {
				if marker := parseHeredocAt(line, i); marker != "" {
					heredocStack = append(heredocStack, marker)
					heredocFirstLine = true
					i++
					continue
				}
			}
			if ch == '#' && !inSingle && !inDouble {
				prev := byte(' ')
				if i > 0 {
					prev = line[i-1]
				}
				if i == 0 || prev == ' ' || prev == '\t' || prev == ';' || prev == '&' || prev == ')' || prev == '(' || prev == '|' {
					bad = append(bad, formatLoc(path, idx+1, firstLine(line[i:])))
					break
				}
			}
		}
	}
	return bad
}

func checkHashComments(path string, src []byte) []string {
	var bad []string
	lines := bytes.Split(src, []byte("\n"))
	for idx, raw := range lines {
		line := string(raw)
		inSingle := false
		inDouble := false
		escaped := false
		for i := 0; i < len(line); i++ {
			ch := line[i]
			if escaped {
				escaped = false
				continue
			}
			if ch == '\\' && !inSingle {
				escaped = true
				continue
			}
			if ch == '\'' && !inDouble {
				inSingle = !inSingle
				continue
			}
			if ch == '"' && !inSingle {
				inDouble = !inDouble
				continue
			}
			if ch == '#' && !inSingle && !inDouble {
				prev := byte(' ')
				if i > 0 {
					prev = line[i-1]
				}
				if i == 0 || prev == ' ' || prev == '\t' || prev == ';' {
					bad = append(bad, formatLoc(path, idx+1, firstLine(line[i:])))
					break
				}
			}
		}
	}
	return bad
}

func parseHeredocAt(line string, idx int) string {
	rest := line[idx+2:]
	if strings.HasPrefix(rest, "<") {
		return ""
	}
	rest = strings.TrimPrefix(rest, "-")
	rest = strings.TrimLeft(rest, " \t")
	if rest == "" {
		return ""
	}
	if rest[0] == '\'' || rest[0] == '"' {
		q := rest[0]
		end := strings.IndexByte(rest[1:], q)
		if end > 0 {
			return rest[1 : 1+end]
		}
		return ""
	}
	j := 0
	for j < len(rest) && ((rest[j] >= 'A' && rest[j] <= 'Z') || (rest[j] >= 'a' && rest[j] <= 'z') || (rest[j] >= '0' && rest[j] <= '9') || rest[j] == '_') {
		j++
	}
	if j > 0 {
		return rest[:j]
	}
	return ""
}

func formatLoc(path string, line int, msg string) string {
	return path + ":" + itoa(line) + ": " + msg
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}

func TestNoComments(t *testing.T) {
	var violations []string
	for _, p := range trackedFiles(t) {
		if skipCommentCheck(p) {
			continue
		}
		src, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		base := filepath.Base(p)
		if strings.HasPrefix(base, "Dockerfile") {
			violations = append(violations, checkHashComments(p, src)...)
			continue
		}
		if strings.HasPrefix(base, "tsconfig") && strings.HasSuffix(base, ".json") {
			violations = append(violations, checkJSONCComments(p, src)...)
			continue
		}
		ext := strings.ToLower(filepath.Ext(p))
		switch ext {
		case ".go":
			violations = append(violations, checkGoComments(p, src)...)
		case ".css":
			violations = append(violations, checkCSSComments(p, src)...)
		case ".html":
			violations = append(violations, checkHTMLComments(p, src)...)
		case ".sql":
			violations = append(violations, checkSQLComments(p, src)...)
		case ".sh":
			violations = append(violations, checkShellComments(p, src)...)
		case ".py":
			violations = append(violations, checkPythonComments(p, src)...)
		case ".yml", ".yaml":
			violations = append(violations, checkHashComments(p, src)...)
		}
	}
	if len(violations) > 0 {
		limit := len(violations)
		if limit > 50 {
			limit = 50
		}
		t.Fatalf("found %d comment violation(s):\n%s", len(violations), strings.Join(violations[:limit], "\n"))
	}
}
