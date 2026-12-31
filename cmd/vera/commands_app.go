package main

import (
	"flag"

	"vera-app/backend"
	"vera-app/backend/render"
)

func appCommands() []*command {
	return []*command{
		versionCommand(),
		updatesCommand(),
		changelogCommand(),
	}
}

func versionCommand() *command {
	return &command{
		name:    "version",
		summary: "Print the CLI's version.",
		usage:   "vera version",
		run: func(a *app) error {
			if err := a.requireArgs(0, "no arguments"); err != nil {
				return err
			}
			if err := a.emitJSON(map[string]any{
				"version":  backend.AppVersion,
				"renderer": render.Active.Name(),
			}); err != nil {
				return err
			}
			a.line("%s (%s)", backend.AppVersion, render.Active.Name())
			return nil
		},
	}
}

func updatesCommand() *command {
	return commandGroup("updates", "What the server says the current release is.",
		&command{
			name:    "check",
			summary: "Compare this build with the published release.",
			usage:   "vera updates check",
			run: func(a *app) error {
				if err := a.requireArgs(0, "no arguments"); err != nil {
					return err
				}
				client, err := a.anonClient()
				if err != nil {
					return err
				}
				var latest backend.ServerRelease
				if err := client.Get("/v1/app/latest", &latest); err != nil {
					return err
				}
				current := backend.AppVersion
				if err := a.emitJSON(map[string]any{
					"current":      current,
					"latest":       latest.Latest,
					"minSupported": latest.MinSupported,
					"notesUrl":     latest.NotesURL,
					"downloads":    latest.Downloads,
					"upToDate":     current == latest.Latest,
				}); err != nil {
					return err
				}
				a.field("This build", current)
				a.field("Latest", latest.Latest)
				a.field("Minimum supported", latest.MinSupported)
				a.field("Notes", latest.NotesURL)
				if current == latest.Latest {
					a.line("Up to date.")
				} else {
					a.line("An update is available.")
				}
				return nil
			},
		},
	)
}

func changelogCommand() *command {
	return &command{
		name:    "changelog",
		summary: "Print the release notes the server serves.",
		usage:   "vera changelog",
		run: func(a *app) error {
			if err := a.requireArgs(0, "no arguments"); err != nil {
				return err
			}
			client, err := a.anonClient()
			if err != nil {
				return err
			}
			var response struct {
				Changelog string `json:"changelog"`
			}
			if err := client.Get("/v1/app/changelog", &response); err != nil {
				return err
			}
			if err := a.emitJSON(map[string]any{"changelog": response.Changelog}); err != nil {
				return err
			}
			a.line("%s", response.Changelog)
			return nil
		},
	}
}

func configCommands() []*command {
	var setJSON bool
	var setAPI string
	config := commandGroup("config", "Local settings for this machine.",
		&command{
			name:    "show",
			summary: "Show the settings, the session, and which server they point at.",
			usage:   "vera config show",
			run: func(a *app) error {
				if err := a.requireArgs(0, "no arguments"); err != nil {
					return err
				}
				cfg, err := LoadConfig()
				if err != nil {
					return err
				}
				e := map[string]any{
					"api":               a.apiBase(),
					"configApi":         cfg.API,
					"defaultJsonOutput": cfg.JSON,
					"hasSession":        false,
					"sessionFile":       "",
				}
				if session := a.loadSession(); session != nil {
					e["hasSession"] = session.Token != ""
					e["sessionEmail"] = session.Email
					e["sessionAPI"] = session.API
					e["sessionSavedAt"] = session.SignedInAt
				}
				if path, err := sessionPath(); err == nil {
					e["sessionFile"] = path
				}
				if err := a.emitJSON(e); err != nil {
					return err
				}
				a.field("API", a.apiBase())
				if cfg.API != "" {
					a.field("Config API", cfg.API)
				}
				if session := a.loadSession(); session != nil && session.Token != "" {
					a.field("Signed in as", session.Email)
				} else {
					a.line("Not signed in.")
				}
				if path, err := sessionPath(); err == nil {
					a.field("Session file", path)
				}
				return nil
			},
		},
		&command{
			name:    "set",
			summary: "Set the default API address, or the default output mode.",
			usage:   "vera config set [--default-api URL] [--json-output]",
			flags: func(fs *flag.FlagSet) {
				fs.StringVar(&setAPI, "default-api", "", "API base URL to use when none is given")
				fs.BoolVar(&setJSON, "json-output", false, "make --json the default for this machine")
			},
			run: func(a *app) error {
				if err := a.requireArgs(0, "no arguments"); err != nil {
					return err
				}
				if setAPI == "" && !setJSON {
					return usagef(a.cmd, "nothing to set; pass --default-api and/or --json-output")
				}
				cfg, err := LoadConfig()
				if err != nil {
					return err
				}
				if setAPI != "" {
					cfg.API = setAPI
				}
				if setJSON {
					cfg.JSON = true
				}
				if err := SaveConfig(cfg); err != nil {
					return err
				}
				path, _ := configPath()
				if err := a.emitJSON(map[string]any{"api": cfg.API, "json": cfg.JSON, "path": path}); err != nil {
					return err
				}
				a.line("Saved to %s", path)
				return nil
			},
		},
		&command{
			name:    "clear",
			summary: "Remove the saved default API address.",
			usage:   "vera config clear",
			run: func(a *app) error {
				if err := a.requireArgs(0, "no arguments"); err != nil {
					return err
				}
				cfg, err := LoadConfig()
				if err != nil {
					return err
				}
				cfg.API = ""
				if err := SaveConfig(cfg); err != nil {
					return err
				}
				if err := a.emitJSON(map[string]any{"api": ""}); err != nil {
					return err
				}
				a.line("Cleared the saved API address.")
				return nil
			},
		},
	)
	return []*command{config}
}
