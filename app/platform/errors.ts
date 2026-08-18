export function isResponse(error: unknown): error is Response {
  return typeof Response !== "undefined" && error instanceof Response;
}

export function formatUnknownErrorSync(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (isResponse(error)) return formatResponseError(error, "");
  if (error instanceof Error) return error.name || "Request failed";
  return String(error);
}

export async function formatUnknownError(error: unknown): Promise<string> {
  if (isResponse(error)) {
    let body = "";
    try {
      body = (await error.clone().text()).trim();
    } catch {
      body = "";
    }
    return formatResponseError(error, body);
  }
  return formatUnknownErrorSync(error);
}

function formatResponseError(response: Response, body: string): string {
  const status = response.status
    ? `Shopify returned ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`
    : "Shopify request failed";
  const detail = messageFromBody(body);
  return detail ? `${status}: ${detail}` : status;
}

function messageFromBody(body: string): string | null {
  if (!body) return null;
  try {
    const json: unknown = JSON.parse(body);
    const fromJson = messageFromJson(json);
    if (fromJson) return fromJson;
  } catch {
    const stripped = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (stripped) return stripped.slice(0, 300);
  }
  return null;
}

function messageFromJson(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.errors)) {
    const messages = record.errors
      .map((item) => (typeof item === "string" ? item : messageFromJson(item)))
      .filter((item): item is string => Boolean(item));
    if (messages.length) return messages.join("; ");
  }
  if (typeof record.errors === "string" && record.errors.trim()) return record.errors.trim();
  if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
  if (typeof record.error === "string" && record.error.trim()) return record.error.trim();
  return null;
}
