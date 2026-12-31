package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"text/tabwriter"
)

func (a *app) emitJSON(v any) error {
	if !a.asJSON {
		return nil
	}
	encoder := json.NewEncoder(a.stdout)
	encoder.SetIndent("", "  ")
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(v); err != nil {
		return fmt.Errorf("write JSON: %w", err)
	}
	return nil
}

func (a *app) wantsJSON() bool { return a.asJSON }

func (a *app) table(headers []string, rows [][]string) {
	if a.asJSON || a.quiet {
		return
	}
	w := tabwriter.NewWriter(a.stdout, 0, 0, 2, ' ', 0)
	if len(headers) > 0 {
		fmt.Fprintln(w, strings.Join(headers, "\t"))
	}
	for _, row := range rows {
		fmt.Fprintln(w, strings.Join(row, "\t"))
	}
	w.Flush()
}

func (a *app) line(format string, args ...any) {
	if a.asJSON || a.quiet {
		return
	}
	fmt.Fprintf(a.stdout, format+"\n", args...)
}

func (a *app) field(label, value string) {
	if a.asJSON || a.quiet {
		return
	}
	fmt.Fprintf(a.stdout, "%-14s %s\n", label+":", value)
}

func (a *app) note(format string, args ...any) {
	if a.quiet {
		return
	}
	fmt.Fprintf(a.stderr, format+"\n", args...)
}

func (a *app) warn(format string, args ...any) {
	fmt.Fprintf(a.stderr, "vera: "+format+"\n", args...)
}

func truncate(text string, limit int) string {
	runes := []rune(strings.Join(strings.Fields(text), " "))
	if len(runes) <= limit {
		return string(runes)
	}
	return string(runes[:limit-1]) + "…"
}

func (a *app) writeAll(p []byte) error {
	if _, err := a.stdout.Write(p); err != nil {
		return fmt.Errorf("write output: %w", err)
	}
	return nil
}
