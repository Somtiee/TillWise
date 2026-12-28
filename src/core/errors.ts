export type ErrorCode =
  | "unauthenticated"
  | "onboarding_required"
  | "forbidden"
  | "not_found"
  | "invalid"
  | "conflict"
  | "unavailable"
  | "server_error";

/** An expected failure. Its message is safe to show to users and to the copilot. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
