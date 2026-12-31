package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"regexp"
	"strings"
)

var verdictMarker = regexp.MustCompile(`class="verdict\s+verdict-(valid|superseded|mismatch|unavailable|notfound)\b`)

func parseVerdict(page string) (string, error) {
	matches := verdictMarker.FindAllStringSubmatch(page, -1)
	switch len(matches) {
	case 1:
		return matches[0][1], nil
	case 0:
		return "", fmt.Errorf("the portal's page does not carry a verdict this tool recognises")
	default:
		return "", fmt.Errorf("the portal's page carries %d verdicts, so none can be trusted", len(matches))
	}
}

func verifyCommand() *command {
	var number, amount string
	return &command{
		name:    "verify",
		summary: "Check a printed document's verification code, as a customer would.",
		usage:   "vera verify <short-id> [--number <quote-number>] [--amount <grand-total>]",
		flags: func(fs *flag.FlagSet) {
			fs.StringVar(&number, "number", "", "also assert the quotation number printed on the document")
			fs.StringVar(&amount, "amount", "", "also assert the grand total printed on the document")
		},
		run: func(a *app) error {
			if err := a.requireArgs(1, "a verification code (the id printed beside the QR code)"); err != nil {
				return err
			}
			shortID := strings.TrimSpace(a.args[0])

			client, err := a.anonClient()
			if err != nil {
				return err
			}

			form := map[string]string{"id": shortID}
			if number != "" {
				form["number"] = number
			}
			if amount != "" {
				form["amount"] = amount
			}
			body, err := client.PostForm("/verify", form)
			if err != nil {
				return err
			}

			verdict, err := parseVerdict(body)
			if err != nil {
				return fmt.Errorf("%w; check it by hand at %s/v/%s", err, a.apiBase(), shortID)
			}

			if err := a.emitJSON(map[string]any{
				"id":      shortID,
				"verdict": verdict,
				"valid":   verdict == "valid",
			}); err != nil {
				return err
			}

			switch verdict {
			case "valid":
				a.line("valid")
				return nil
			case "notfound":
				return &exitCoder{code: exitNotFound, message: fmt.Sprintf("no document matches %s", shortID)}
			case "mismatch":
				return &exitCoder{code: exitValidation, message: fmt.Sprintf("%s does not match the record: the printed figures or the code have been altered", shortID)}
			case "superseded":
				return &exitCoder{code: exitValidation, message: fmt.Sprintf("%s is genuine but a later revision replaced it", shortID)}
			default:
				return &exitCoder{code: exitServer, message: "the verification portal could not answer right now; try again shortly"}
			}
		},
	}
}

type exitCoder struct {
	code    int
	message string
}

func (e *exitCoder) Error() string { return e.message }

func readInputFile(path string) ([]byte, error) {
	if path == "-" {
		data, err := io.ReadAll(io.LimitReader(os.Stdin, 8<<20))
		if err != nil {
			return nil, fmt.Errorf("read input from stdin: %w", err)
		}
		if len(data) == 0 {
			return nil, fmt.Errorf("nothing on stdin")
		}
		return data, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	return data, nil
}
