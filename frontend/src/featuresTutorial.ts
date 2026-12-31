import type { SettingsStorage } from "./workspaceSettings";

export type FeaturesTutorialWorkspace = "quotation" | "purchase-order";

export const FEATURES_TUTORIAL_VERSION = 1;

export type FeaturesTutorialCompletion = Record<
  FeaturesTutorialWorkspace,
  boolean
>;

export const EMPTY_FEATURES_TUTORIAL: FeaturesTutorialCompletion = {
  quotation: false,
  "purchase-order": false,
};

interface StoredFeaturesTutorial {
  version: number;
  completed: Partial<Record<FeaturesTutorialWorkspace, boolean>>;
}

export function featuresTutorialKey(userId: number): string {
  return `vera-features-tutorial:${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function completionFromRecord(
  completed: Record<string, unknown> | undefined
): FeaturesTutorialCompletion {
  return {
    quotation: completed?.quotation === true,
    "purchase-order": completed?.["purchase-order"] === true,
  };
}

export function readFeaturesTutorial(
  storage: SettingsStorage | null,
  userId: number | null
): FeaturesTutorialCompletion {
  if (storage === null || userId === null) {
    return { ...EMPTY_FEATURES_TUTORIAL };
  }
  try {
    const raw = storage.getItem(featuresTutorialKey(userId));
    if (raw === null || raw.trim() === "") {
      return { ...EMPTY_FEATURES_TUTORIAL };
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      parsed.version !== FEATURES_TUTORIAL_VERSION ||
      !isRecord(parsed.completed)
    ) {
      return { ...EMPTY_FEATURES_TUTORIAL };
    }
    return completionFromRecord(parsed.completed);
  } catch {
    return { ...EMPTY_FEATURES_TUTORIAL };
  }
}

export function markFeaturesTutorialComplete(
  storage: SettingsStorage | null,
  userId: number | null,
  workspace: FeaturesTutorialWorkspace
): FeaturesTutorialCompletion {
  const current = readFeaturesTutorial(storage, userId);
  const next: FeaturesTutorialCompletion = { ...current, [workspace]: true };
  if (storage === null || userId === null) return next;
  try {
    const record: StoredFeaturesTutorial = {
      version: FEATURES_TUTORIAL_VERSION,
      completed: {
        quotation: next.quotation,
        "purchase-order": next["purchase-order"],
      },
    };
    storage.setItem(featuresTutorialKey(userId), JSON.stringify(record));
  } catch {
  }
  return next;
}

export function clearFeaturesTutorial(
  storage: SettingsStorage | null,
  userId: number | null
): FeaturesTutorialCompletion {
  if (storage !== null && userId !== null) {
    try {
      storage.removeItem(featuresTutorialKey(userId));
    } catch {
    }
  }
  return { ...EMPTY_FEATURES_TUTORIAL };
}
