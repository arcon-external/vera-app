export function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim() !== "") return error;
  if (error instanceof Error && error.message.trim() !== "") return error.message;
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim() !== "") return message;
    const code = (error as { code?: unknown }).code;
    if (
      typeof code === "string" &&
      /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/i.test(code.trim())
    ) {
      return readableCode(code);
    }
  }
  return fallback;
}

function readableCode(code: string): string {
  const text = code.trim().replace(/[_-]+/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
