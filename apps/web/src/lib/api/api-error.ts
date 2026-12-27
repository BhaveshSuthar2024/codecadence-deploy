export type ApiErrorKind =
  "http" | "network" | "invalid-response" | "configuration";

const STATUS_MESSAGES: Record<number, string> = {
  400: "The request was invalid. Check your information and try again.",
  401: "Your session has expired. Please sign in again.",
  403: "You don’t have permission to perform this action.",
  404: "The requested resource could not be found.",
  409: "This request conflicts with existing data.",
  422: "Some of the submitted information is invalid.",
  429: "Too many requests. Please wait a moment and try again.",
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly kind: ApiErrorKind,
    public readonly status?: number,
    public readonly details?: {
      code?: string;
      limit?: string;
      retryAfterSeconds?: number;
      retryAfter?: string;
    },
  ) {
    super(message);
    this.name = "ApiError";
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function responseMessage(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;

  const message = body.message;

  if (typeof message === "string" && message.trim()) {
    return message.trim();
  }

  if (Array.isArray(message)) {
    const messages = message.filter(
      (item): item is string =>
        typeof item === "string" && item.trim().length > 0,
    );
    if (messages.length > 0) return messages.join(", ");
  }

  return undefined;
}

export function createHttpApiError(
  status: number,
  body: unknown,
  retryAfter?: string,
): ApiError {
  const message =
    status >= 500
      ? "The server encountered an error. Please try again later."
      : (responseMessage(body) ??
        STATUS_MESSAGES[status] ??
        `Request failed with status ${status}.`);

  const fields = isRecord(body) ? body : {};
  return new ApiError(message, "http", status, {
    code: typeof fields.code === "string" ? fields.code : undefined,
    limit: typeof fields.limit === "string" ? fields.limit : undefined,
    retryAfterSeconds:
      typeof fields.retryAfterSeconds === "number"
        ? fields.retryAfterSeconds
        : undefined,
    retryAfter,
  });
}
