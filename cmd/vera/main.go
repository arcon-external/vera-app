package main

import (
	"fmt"
	"io"
	"os"
)

func main() {
	os.Exit(Run(os.Args[1:], os.Stdout, os.Stderr))
}

func Run(args []string, stdout, stderr io.Writer) int {
	return newApp(stdout, stderr).run(args)
}

const (
	exitOK         = 0
	exitError      = 1
	exitUsage      = 2
	exitAuth       = 3
	exitNotFound   = 4
	exitValidation = 5
	exitServer     = 6
)

type usageError struct {
	message string
	command *command
}

func (e *usageError) Error() string { return e.message }

func usagef(cmd *command, format string, args ...any) error {
	return &usageError{message: fmt.Sprintf(format, args...), command: cmd}
}
