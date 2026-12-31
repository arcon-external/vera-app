package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"strings"

	"vera-app/backend/apiclient"
)

const productionAPI = "https://api.arconpentapersada.co.id"

func newApp(stdout, stderr io.Writer) *app {
	return &app{stdout: stdout, stderr: stderr}
}

func (a *app) apiBase() string {
	if a.apiURL != "" {
		return strings.TrimRight(a.apiURL, "/")
	}
	if env := strings.TrimSpace(os.Getenv("VERA_API_URL")); env != "" {
		return strings.TrimRight(env, "/")
	}
	if s := a.loadSession(); s != nil && s.API != "" {
		return strings.TrimRight(s.API, "/")
	}
	return productionAPI
}

func (a *app) tokenFor(base string) string {
	if a.token != "" {
		return a.token
	}
	if env := strings.TrimSpace(os.Getenv("VERA_TOKEN")); env != "" {
		return env
	}
	s := a.loadSession()
	if s == nil || s.Token == "" {
		return ""
	}
	if s.API != "" && strings.TrimRight(s.API, "/") != strings.TrimRight(base, "/") {
		return ""
	}
	return s.Token
}

func (a *app) newClient() (*apiclient.Client, string, error) {
	base := a.apiBase()

	if err := checkTransport(base, a.insecure); err != nil {
		return nil, "", err
	}

	token := a.tokenFor(base)
	c := apiclient.New(base, func() string { return token })
	c.SetTimeout(a.timeout)
	return c, token, nil
}

func (a *app) client() (*apiclient.Client, error) {
	c, token, err := a.newClient()
	if err != nil {
		return nil, err
	}
	if token == "" {
		return nil, errNotSignedIn
	}
	return c, nil
}

func (a *app) anonClient() (*apiclient.Client, error) {
	c, _, err := a.newClient()
	return c, err
}

func checkTransport(base string, insecure bool) error {
	parsed, err := url.Parse(base)
	if err != nil || parsed.Host == "" {
		return usagef(nil, "%q is not a usable API URL", base)
	}
	if parsed.Scheme == "https" || insecure {
		return nil
	}
	host := parsed.Hostname()
	if host == "localhost" || host == "127.0.0.1" || host == "::1" {
		return nil
	}
	return fmt.Errorf("%s is plain http on a remote host, so a password or token would cross the network in clear; use https or pass --insecure if you know the network is trusted", base)
}

func (a *app) requireSession() (*Session, error) {
	s := a.loadSession()
	if s == nil || s.Token == "" {
		return nil, errNotSignedIn
	}
	return s, nil
}

var errNotSignedIn = errors.New("not signed in; run 'vera login'")

func (a *app) loadSession() *Session {
	if a.sessionDone {
		return a.session
	}
	a.sessionDone = true
	a.session, a.sessionErr = LoadSession()
	if a.sessionErr != nil {
		a.session = nil
	}
	return a.session
}

func exitCodeFor(err error) int {
	var explicit *exitCoder
	if errors.As(err, &explicit) {
		return explicit.code
	}
	switch status := apiclient.StatusOf(err); {
	case status == 401 || status == 403:
		return exitAuth
	case status == 404:
		return exitNotFound
	case status == 400 || status == 422:
		return exitValidation
	case status == 429:
		return exitServer
	case status >= 500:
		return exitServer
	}
	if errors.Is(err, errNotSignedIn) {
		return exitAuth
	}
	var netErr net.Error
	if errors.As(err, &netErr) {
		return exitServer
	}
	return exitError
}

func (a *app) confirm(format string, args ...any) error {
	if a.assumeYes {
		return nil
	}
	if !isTerminal(os.Stdin) {
		return usagef(a.cmd, "%s (pass --yes to confirm in a non-interactive run)", fmt.Sprintf(format, args...))
	}
	fmt.Fprintf(a.stderr, "%s [y/N] ", fmt.Sprintf(format, args...))
	reader := bufio.NewReader(os.Stdin)
	line, err := reader.ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return fmt.Errorf("read confirmation: %w", err)
	}
	switch strings.ToLower(strings.TrimSpace(line)) {
	case "y", "yes":
		return nil
	}
	return errors.New("cancelled")
}

func isTerminal(f *os.File) bool {
	info, err := f.Stat()
	if err != nil {
		return false
	}
	return info.Mode()&os.ModeCharDevice != 0
}

func readPassword() (string, error) {
	data, err := io.ReadAll(io.LimitReader(os.Stdin, 4096))
	if err != nil {
		return "", fmt.Errorf("read password from stdin: %w", err)
	}
	password := strings.TrimRight(string(data), "\r\n")
	if password == "" {
		return "", errors.New("no password on stdin")
	}
	return password, nil
}

func (a *app) parseID(what, value string) (int64, error) {
	var id int64
	if _, err := fmt.Sscanf(value, "%d", &id); err != nil || id <= 0 {
		return 0, usagef(a.cmd, "%s must be a positive number, got %q", what, value)
	}
	return id, nil
}

func (a *app) requireArgs(count int, form string) error {
	if len(a.args) == count {
		return nil
	}
	if count == 0 {
		return usagef(a.cmd, "%s takes no arguments, got %d", a.cmd.path(), len(a.args))
	}
	return usagef(a.cmd, "expected %s", form)
}
