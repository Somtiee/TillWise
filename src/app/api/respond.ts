import { z } from "zod";
import { AppError, type ErrorCode } from "@/core/errors";

const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  onboarding_required: 409,
  forbidden: 403,
  not_found: 404,
  invalid: 422,
  conflict: 409,
  unavailable: 503,
  server_error: 500,
};

/** Expected errors keep their message; anything else is logged and hidden. */
export function errorBody(error: unknown): { error: { code: ErrorCode | "internal"; message: string } } {
  if (error instanceof AppError) return { error: { code: error.code, message: error.message } };
  console.error(error);
  return { error: { code: "internal", message: "Something went wrong. Nothing was changed." } };
}

export async function respond(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json({ data: await work() });
  } catch (error) {
    const body = errorBody(error);
    return Response.json(body, { status: body.error.code === "internal" ? 500 : STATUS[body.error.code] });
  }
}

/** Requiring a JSON content type makes browsers preflight cross-site posts, which blocks CSRF. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new AppError("invalid", "Send JSON with content-type application/json");
  }
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) throw new AppError("invalid", z.prettifyError(parsed.error));
  return parsed.data;
}
