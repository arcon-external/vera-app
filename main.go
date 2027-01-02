package main

import (
	"context"
	"embed"
	"fmt"
	"os"

	"vera-app/backend"
	"vera-app/backend/apiclient"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"

	_ "golang.org/x/image/bmp"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	quotationApp := &backend.Quotation{}

	apiBase, err := apiBaseURL()
	if err != nil {
		fmt.Fprintf(os.Stderr, "configure API endpoint: %v\n", err)
		os.Exit(1)
	}
	backend.ConfigureEnvironment(appEnvironment())
	client := apiclient.New(apiBase, backend.SessionToken)
	backend.ConfigureAPI(client)
	authAPI := backend.NewAuthAPI()
	adminAPI := backend.NewAdminAPI()
	approvalAPI := backend.NewApprovalAPI()
	updateAPI := backend.NewUpdateAPI()
	recoveryAPI := backend.NewRecoveryAPI()

	err = wails.Run(&options.App{
		Title:            appTitle(),
		Width:            1024,
		Height:           768,
		Assets:           assets,
		BackgroundColour: &options.RGBA{R: 27, G: 38, B: 54, A: 1},
		OnStartup: func(ctx context.Context) {
			adminAPI.SetContext(ctx)
			if err := backend.Startup(quotationApp, ctx); err != nil {
				fmt.Fprintf(os.Stderr, "startup failed: %v\n", err)
				os.Exit(1)
			}
		},
		Bind: []interface{}{
			quotationApp,
			authAPI,
			adminAPI,
			approvalAPI,
			updateAPI,
			recoveryAPI,
		},
	})

	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
}
