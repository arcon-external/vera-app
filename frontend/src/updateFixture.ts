import type { backend } from "@backend/models";

export const UPDATE_NEWER: backend.UpdateInfo = {
  Current: "v0.12.1",
  Latest: "v0.13.1",
  NotesURL: "https://api.arconpentapersada.co.id/v1/app/changelog",
  DownloadURL:
    "https://vera-downloads-508411.storage.googleapis.com/Vera-v0.13.1-windows-amd64-installer.exe",
  UpdateAvailable: true,
  Required: false,
};

export const UPDATE_REQUIRED: backend.UpdateInfo = {
  ...UPDATE_NEWER,
  Required: true,
};
