package main

import (
	"flag"
	"fmt"
	"os"
	"strconv"
	"strings"

	"vera-app/backend/apiclient"
)

type PlatformMintedOrgKey struct {
	ID        int64  `json:"id"`
	Key       string `json:"key"`
	KeyPrefix string `json:"keyPrefix"`
	Label     string `json:"label"`
	CreatedAt string `json:"createdAt"`
	ExpiresAt string `json:"expiresAt"`
}

type PlatformOrgKeySummary struct {
	ID              int64   `json:"id"`
	KeyPrefix       string  `json:"keyPrefix"`
	Label           string  `json:"label"`
	Status          string  `json:"status"`
	CreatedAt       string  `json:"createdAt"`
	ExpiresAt       string  `json:"expiresAt"`
	RedeemedAt      *string `json:"redeemedAt"`
	RedeemedOrgID   string  `json:"redeemedOrgId"`
	RedeemedOrgName string  `json:"redeemedOrgName"`
	RevokedAt       *string `json:"revokedAt"`
}

func platformCommands() *command {
	return commandGroup("platform", "Platform operator tools.",
		platformMintOrgKeyCommand(),
		platformListOrgKeysCommand(),
		platformRevokeOrgKeyCommand(),
	)
}

func platformClient(a *app, platformToken string) (*apiclient.Client, error) {
	token := strings.TrimSpace(platformToken)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("VERA_PLATFORM_OPERATOR_TOKEN"))
	}
	if token == "" {
		return nil, fmt.Errorf("a platform operator token is required; pass --platform-token or set VERA_PLATFORM_OPERATOR_TOKEN")
	}
	client, err := a.anonClient()
	if err != nil {
		return nil, err
	}
	client.SetPlatformToken(token)
	return client, nil
}

func platformMintOrgKeyCommand() *command {
	var platformToken string
	var label string
	var ttlHours int
	return &command{
		name:    "mint-org-key",
		summary: "Mint an organization creation key.",
		usage:   "vera platform mint-org-key [--platform-token ...] [--label ...] [--ttl-hours 168]",
		flags: func(fs *flag.FlagSet) {
			fs.StringVar(&platformToken, "platform-token", "", "platform operator token (default: $VERA_PLATFORM_OPERATOR_TOKEN)")
			fs.StringVar(&label, "label", "", "a note to identify the key")
			fs.IntVar(&ttlHours, "ttl-hours", 168, "how long the key stays valid")
		},
		run: func(a *app) error {
			if err := a.requireArgs(0, "no arguments"); err != nil {
				return err
			}
			client, err := platformClient(a, platformToken)
			if err != nil {
				return err
			}
			var minted PlatformMintedOrgKey
			if err := client.Post("/v1/platform/org-creation-keys", map[string]any{
				"label":    label,
				"ttlHours": ttlHours,
			}, &minted); err != nil {
				return err
			}
			if err := a.emitJSON(minted); err != nil {
				return err
			}
			a.field("ID", fmt.Sprintf("%d", minted.ID))
			a.field("Key", minted.Key)
			a.field("Prefix", minted.KeyPrefix)
			a.field("Label", minted.Label)
			a.field("Expires", minted.ExpiresAt)
			a.note("This key is shown once; store it now.")
			return nil
		},
	}
}

func platformListOrgKeysCommand() *command {
	var platformToken string
	return &command{
		name:    "list-org-keys",
		summary: "List organization creation keys.",
		usage:   "vera platform list-org-keys [--platform-token ...]",
		flags: func(fs *flag.FlagSet) {
			fs.StringVar(&platformToken, "platform-token", "", "platform operator token (default: $VERA_PLATFORM_OPERATOR_TOKEN)")
		},
		run: func(a *app) error {
			if err := a.requireArgs(0, "no arguments"); err != nil {
				return err
			}
			client, err := platformClient(a, platformToken)
			if err != nil {
				return err
			}
			var response struct {
				Keys []PlatformOrgKeySummary `json:"keys"`
			}
			if err := client.Get("/v1/platform/org-creation-keys", &response); err != nil {
				return err
			}
			if response.Keys == nil {
				response.Keys = []PlatformOrgKeySummary{}
			}
			if err := a.emitJSON(map[string]any{"keys": response.Keys}); err != nil {
				return err
			}
			if len(response.Keys) == 0 {
				a.line("No organization creation keys.")
				return nil
			}
			rows := make([][]string, 0, len(response.Keys))
			for _, key := range response.Keys {
				redeemed := key.RedeemedOrgName
				if redeemed == "" {
					redeemed = "-"
				}
				rows = append(rows, []string{
					strconv.FormatInt(key.ID, 10),
					key.KeyPrefix,
					key.Label,
					key.Status,
					key.ExpiresAt,
					redeemed,
				})
			}
			a.table([]string{"ID", "PREFIX", "LABEL", "STATUS", "EXPIRES", "REDEEMED BY"}, rows)
			return nil
		},
	}
}

func platformRevokeOrgKeyCommand() *command {
	var platformToken string
	return &command{
		name:    "revoke-org-key",
		summary: "Revoke an organization creation key.",
		usage:   "vera platform revoke-org-key <id> [--platform-token ...]",
		flags: func(fs *flag.FlagSet) {
			fs.StringVar(&platformToken, "platform-token", "", "platform operator token (default: $VERA_PLATFORM_OPERATOR_TOKEN)")
		},
		run: func(a *app) error {
			if err := a.requireArgs(1, "a key id"); err != nil {
				return err
			}
			id, err := a.parseID("key id", a.args[0])
			if err != nil {
				return err
			}
			client, err := platformClient(a, platformToken)
			if err != nil {
				return err
			}
			var response struct {
				Status string `json:"status"`
			}
			if err := client.Post(fmt.Sprintf("/v1/platform/org-creation-keys/%d/revoke", id), nil, &response); err != nil {
				return err
			}
			if err := a.emitJSON(map[string]any{"id": id, "status": response.Status}); err != nil {
				return err
			}
			a.line("Revoked organization creation key %d.", id)
			return nil
		},
	}
}
