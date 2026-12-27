import { ApiError, createHttpApiError } from "./api-error";

type ApiRequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
};

function getApiUrl(endpoint: string): string {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;

  if (!baseUrl) {
    throw new ApiError(
      "NEXT_PUBLIC_API_URL is not configured.",
      "configuration",
    );
  }

  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;
  return `${baseUrl.replace(/\/+$/, "")}${normalizedEndpoint}`;
}

async function parseResponse(response: Response): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }

    throw new ApiError(
      "Unable to receive a response from the server. Please try again.",
      "network",
      response.status,
    );
  }

  if (!text) return null;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(
      "The server returned an invalid response.",
      "invalid-response",
      response.status,
    );
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { body, headers, ...rest } = options;
  const url = getApiUrl(endpoint);
  const requestHeaders = new Headers(headers);
  requestHeaders.set("Accept", "application/json");
  if (body !== undefined && !requestHeaders.has("Content-Type")) {
    requestHeaders.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      credentials: "include",
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }

    throw new ApiError(
      "Unable to connect to the server. Check your connection and try again.",
      "network",
    );
  }

  let data: unknown;
  try {
    data = await parseResponse(response);
  } catch (error) {
    if (
      response.ok ||
      !(error instanceof ApiError) ||
      error.kind !== "invalid-response"
    ) {
      throw error;
    }
    data = null;
  }

  if (!response.ok) {
    throw createHttpApiError(
      response.status,
      data,
      response.headers.get("Retry-After") ?? undefined,
    );
  }

  return data as T;
}
