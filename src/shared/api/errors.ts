export function readApiErrorParts(error: unknown): { code: string; message: string } {
  if (typeof error === "object" && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    return {
      code: typeof record.code === "string" ? record.code : "",
      message: typeof record.message === "string" ? record.message : "",
    };
  }
  if (typeof error === "string") {
    const trimmed = error.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as { code?: unknown; message?: unknown };
        return {
          code: typeof parsed.code === "string" ? parsed.code : "",
          message: typeof parsed.message === "string" ? parsed.message : "",
        };
      } catch {
        return { code: "", message: trimmed };
      }
    }
    return { code: "", message: trimmed };
  }
  return { code: "", message: "" };
}

export function formatApiError(
  error: unknown,
  fallback = "No se pudo completar la operación.",
): string {
  const { message } = readApiErrorParts(error);
  return message.trim() || fallback;
}
