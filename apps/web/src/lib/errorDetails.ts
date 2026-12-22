export type ErrorDetails = {
  status?: number;
  name?: string;
  message: string;
  stack?: string;
  cause?: string;
  url?: string;
  eventId?: string;
};

function stringifyValue(value: unknown): string {
  if (value instanceof Error) {
    return value.stack || `${value.name}: ${value.message}`;
  }
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function extractErrorDetails(error: unknown, url?: string): ErrorDetails {
  if (error instanceof Error) {
    const cause = error.cause !== undefined ? stringifyValue(error.cause) : undefined;
    return {
      name: error.name || "Error",
      message: error.message || error.name || "Unexpected error",
      stack: error.stack,
      ...(cause ? { cause } : {}),
      ...(url ? { url } : {}),
    };
  }
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    const message =
      typeof record.message === "string" && record.message
        ? record.message
        : stringifyValue(error);
    const name = typeof record.name === "string" && record.name ? record.name : undefined;
    const stack = typeof record.stack === "string" && record.stack ? record.stack : undefined;
    const cause = record.cause !== undefined ? stringifyValue(record.cause) : undefined;
    const status = typeof record.status === "number" ? record.status : undefined;
    return {
      ...(status !== undefined ? { status } : {}),
      ...(name ? { name } : {}),
      message,
      ...(stack ? { stack } : {}),
      ...(cause ? { cause } : {}),
      ...(url ? { url } : {}),
    };
  }
  return {
    message: typeof error === "string" && error ? error : String(error ?? "Unexpected error"),
    ...(url ? { url } : {}),
  };
}

export function formatErrorReport(details: ErrorDetails, extra?: { status?: number; build?: string; release?: string }): string {
  const lines: string[] = [];
  const status = extra?.status ?? details.status;
  const heading = [status ? `HTTP ${status}` : "", details.name || "Error", details.message].filter(Boolean).join(" — ");
  lines.push(heading);
  if (details.url) lines.push(`URL: ${details.url}`);
  if (details.eventId) lines.push(`Sentry Event ID: ${details.eventId}`);
  if (extra?.release) lines.push(`Release: ${extra.release}`);
  else if (extra?.build) lines.push(`Build: ${extra.build}`);
  if (details.cause) lines.push("", "Cause:", details.cause);
  if (details.stack) lines.push("", "Stack:", details.stack);
  return lines.join("\n");
}
