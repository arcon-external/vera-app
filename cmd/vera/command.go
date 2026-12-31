package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"
	"time"
)

type command struct {
	name    string
	summary string
	usage   string
	flags   func(*flag.FlagSet)
	run     func(*app) error
	sub     []*command

	parent *command
}

func (c *command) path() string {
	if c.parent == nil {
		return "vera"
	}
	return c.parent.path() + " " + c.name
}

func (c *command) find(args []string) (*command, []string) {
	var flags []string
	rest := args
	for len(rest) > 0 {
		if width := leadingFlagWidth(rest); width > 0 {
			flags = append(flags, rest[:width]...)
			rest = rest[width:]
			continue
		}
		matched := false
		for _, child := range c.sub {
			if child.name == rest[0] {
				c = child
				rest = rest[1:]
				matched = true
				break
			}
		}
		if !matched {
			break
		}
	}
	return c, append(flags, rest...)
}

var globalValueFlags = map[string]bool{"api": true, "token": true, "timeout": true}

func leadingFlagWidth(args []string) int {
	token := args[0]
	if token == "-" || token == "--" || !strings.HasPrefix(token, "-") {
		return 0
	}
	if strings.HasPrefix(token, "--") {
		name := token[2:]
		if strings.Contains(name, "=") {
			return 1
		}
		if globalValueFlags[name] && len(args) > 1 {
			return 2
		}
		return 1
	}
	return 1
}

type app struct {
	stdout io.Writer
	stderr io.Writer

	apiURL    string
	token     string
	asJSON    bool
	quiet     bool
	assumeYes bool
	insecure  bool
	timeout   time.Duration

	fs   *flag.FlagSet
	cmd  *command
	args []string

	session     *Session
	sessionErr  error
	sessionDone bool
}

func (a *app) run(args []string) int {
	root := a.tree()

	if len(args) == 0 {
		a.printHelp(root)
		return exitOK
	}
	if args[0] == "help" {
		target, rest := root.find(args[1:])
		if len(rest) > 0 {
			fmt.Fprintf(a.stderr, "vera: no such command %q\n", strings.Join(rest, " "))
			fmt.Fprintf(a.stderr, "run 'vera' for the command list\n")
			return exitUsage
		}
		a.printHelp(target)
		return exitOK
	}

	cmd, rest := root.find(args)
	if cmd == root && len(rest) > 0 && !strings.HasPrefix(rest[0], "-") {
		fmt.Fprintf(a.stderr, "vera: unknown command %q\n", rest[0])
		fmt.Fprintf(a.stderr, "run 'vera' for the command list, or 'vera help <command>'\n")
		return exitUsage
	}

	fs := flag.NewFlagSet(cmd.path(), flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.Usage = func() {}
	a.registerGlobals(fs)
	if cmd.flags != nil {
		cmd.flags(fs)
	}
	a.fs = fs
	a.cmd = cmd

	positional, err := parseInterspersed(fs, rest)
	if err != nil {
		return a.fail(cmd, err)
	}
	a.args = positional

	if cmd.run == nil {
		if len(positional) > 0 {
			fmt.Fprintf(a.stderr, "vera: %q is not a command under %q\n", positional[0], cmd.path())
			fmt.Fprintf(a.stderr, "available: %s\n", childNames(cmd))
			return exitUsage
		}
		a.printHelp(cmd)
		return exitOK
	}

	if err := cmd.run(a); err != nil {
		return a.fail(cmd, err)
	}
	return exitOK
}

func (a *app) registerGlobals(fs *flag.FlagSet) {
	fs.StringVar(&a.apiURL, "api", "", "API base URL (default: the signed-in server, VERA_API_URL, or production)")
	fs.StringVar(&a.token, "token", "", "session token (default: the stored session, or VERA_TOKEN)")
	fs.BoolVar(&a.asJSON, "json", false, "print machine-readable JSON")
	fs.BoolVar(&a.quiet, "quiet", false, "print nothing on success")
	fs.BoolVar(&a.assumeYes, "yes", false, "do not prompt for confirmation")
	fs.BoolVar(&a.insecure, "insecure", false, "allow sending credentials over plain http to a remote host")
	fs.DurationVar(&a.timeout, "timeout", 60*time.Second, "per-request timeout")
}

func parseInterspersed(fs *flag.FlagSet, args []string) ([]string, error) {
	var positional []string
	rest := args
	for {
		if err := fs.Parse(rest); err != nil {
			return nil, err
		}
		rest = fs.Args()
		if len(rest) == 0 {
			return positional, nil
		}
		if rest[0] == "--" {
			return append(positional, rest[1:]...), nil
		}
		positional = append(positional, rest[0])
		rest = rest[1:]
	}
}

func (a *app) fail(cmd *command, err error) int {
	var usage *usageError
	if errors.As(err, &usage) {
		fmt.Fprintf(a.stderr, "vera: %s\n", usage.message)
		if usage.command != nil {
			fmt.Fprintf(a.stderr, "usage: %s\n", usage.command.usage)
			fmt.Fprintf(a.stderr, "run 'vera help %s'\n", strings.TrimPrefix(usage.command.path(), "vera "))
		}
		return exitUsage
	}

	code := exitCodeFor(err)
	fmt.Fprintf(a.stderr, "vera: %s\n", err)
	return code
}

func (a *app) printHelp(cmd *command) {
	if len(cmd.sub) == 0 {
		a.printCommandHelp(cmd)
		return
	}

	if cmd.usage != "" {
		fmt.Fprintf(a.stdout, "%s\n\n", cmd.usage)
	}
	if cmd.summary != "" {
		fmt.Fprintf(a.stdout, "%s\n\n", cmd.summary)
	}

	if cmd.run != nil || cmd.usage != "" {
		fmt.Fprintf(a.stdout, "Usage:\n  %s\n\n", usageLine(cmd))
	}

	fmt.Fprintf(a.stdout, "Commands:\n")
	width := 0
	for _, child := range cmd.sub {
		if len(child.name) > width {
			width = len(child.name)
		}
	}
	for _, child := range cmd.sub {
		fmt.Fprintf(a.stdout, "  %-*s  %s\n", width, child.name, child.summary)
	}

	if cmd.parent == nil {
		fmt.Fprintf(a.stdout, `
Global flags (accepted by every command, before or after the verb):
  --api URL      API base URL
  --json         machine-readable output
  --quiet        print nothing on success
  --yes          skip confirmation prompts
  --timeout D    per-request timeout (default 60s)

Run 'vera help <command>' for one command, e.g. 'vera help quotations export'.
`)
	}
}

func (a *app) printCommandHelp(cmd *command) {
	if cmd.summary != "" {
		fmt.Fprintf(a.stdout, "%s\n\n", cmd.summary)
	}
	fmt.Fprintf(a.stdout, "Usage:\n  %s\n", usageLine(cmd))
	if cmd.flags != nil {
		fs := flag.NewFlagSet(cmd.path(), flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		cmd.flags(fs)
		var lines []string
		fs.VisitAll(func(f *flag.Flag) {
			lines = append(lines, fmt.Sprintf("  --%-14s %s", f.Name, f.Usage))
		})
		if len(lines) > 0 {
			fmt.Fprintf(a.stdout, "\nFlags:\n%s\n", strings.Join(lines, "\n"))
		}
	}
}

func childNames(c *command) string {
	names := make([]string, 0, len(c.sub))
	for _, child := range c.sub {
		names = append(names, child.name)
	}
	return strings.Join(names, ", ")
}

func usageLine(cmd *command) string {
	if cmd.usage != "" {
		return cmd.usage
	}
	return cmd.path()
}
