export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export const httpErrors = {
  badRequest: (message = "Bad request") => new ApiError(400, "bad_request", message),
  invalidJson: () => new ApiError(400, "invalid_json", "Request body is not valid JSON"),
  unauthenticated: (message = "Sign in required") => new ApiError(401, "unauthenticated", message),
  forbidden: (message = "You do not have permission to do that") => new ApiError(403, "forbidden", message),
  notFound: (message = "Not found") => new ApiError(404, "not_found", message),
  conflict: (message: string) => new ApiError(409, "conflict", message),
  validation: (message: string) => new ApiError(422, "validation_failed", message),
  rateLimited: (message = "Too many requests, slow down") => new ApiError(429, "rate_limited", message),
  payloadTooLarge: () => new ApiError(413, "payload_too_large", "Request body is too large"),
  notImplemented: (message: string) => new ApiError(501, "not_implemented", message),
  upstream: (message: string) => new ApiError(502, "upstream_error", message),
  unavailable: (code: string, message: string) => new ApiError(503, code, message),
};

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && ["SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY"].includes((err as { code?: string }).code ?? "");
}
