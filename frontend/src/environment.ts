export type AppEnvironment = "production" | "staging" | "dev";

export function normalizeAppEnvironment(value: unknown): AppEnvironment {
  if (typeof value !== "string") return "production";
  const normalized = value.trim().toLowerCase();
  if (normalized === "staging") return "staging";
  if (normalized === "dev" || normalized === "development") return "dev";
  return "production";
}
