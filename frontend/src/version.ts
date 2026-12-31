
export function displayVersion(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (trimmed === "") return "dev";
  const withoutPrefix = trimmed.replace(/^v+/, "");
  if (withoutPrefix === "" || withoutPrefix.toLowerCase() === "dev") return "dev";
  return `v${withoutPrefix}`;
}
