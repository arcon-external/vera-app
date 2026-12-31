package main

import (
	"fmt"
	"os"

	"golang.org/x/term"
)

func stdin() *os.File { return os.Stdin }

func readPasswordMasked(prompt string) (string, error) {
	fd := int(os.Stdin.Fd())
	fmt.Fprint(os.Stderr, prompt)
	data, err := term.ReadPassword(fd)
	fmt.Fprintln(os.Stderr)
	if err != nil {
		return "", fmt.Errorf("read password: %w", err)
	}
	if len(data) == 0 {
		return "", fmt.Errorf("no password entered")
	}
	return string(data), nil
}
