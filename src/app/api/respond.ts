import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { AppError, type ErrorCode } from "@/core/errors";
import { log, requestId, withRequest } from "@/core/log";
import { settled } from "@/core/operations";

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

/** Expected errors keep their message; anything else is logged and hidden. `request` is what to look for in the log. */
export function errorBody(error: unknown): { error: { code: ErrorCode | "internal"; message: string; request?: string } } {
  if (error instanceof AppError) return { error: { code: error.code, message: error.message } };
  log("error", "unexpected error", { error });
  return { error: { code: "internal", message: "Something went wrong. Nothing was changed.", request: requestId() } };
}

const statusOf = (code: ErrorCode | "internal") => (code === "internal" ? 500 : STATUS[code]);

/** The path without its query, which can hold what someone searched for. Set by the sign-in check in middleware.ts. */
async function pathOf(): Promise<string | undefined> {
  try {
    const url = (await headers()).get("x-url");
    return url ? new URL(url).pathname : undefined;
  } catch {
    return undefined; // Not inside a request, as in a test.
  }
}

/** Gives the work a request id, waits for what it left running before the server may stop, and logs one line at the end. */
export async function traced(work: () => Promise<Response>): Promise<Response> {
  const id = randomUUID().slice(0, 8);
  return withRequest(id, async () => {
    const started = Date.now();
    const path = await pathOf();
    const response = await work();
    log(response.status >= 500 ? "error" : "info", "request", { path, status: response.status, ms: Date.now() - started });
    try {
      after(settled);
    } catch {
      // Not inside a request, as in a test.
    }
    response.headers.set("x-request-id", id);
    return response;
  });
}

export const respond = (work: () => Promise<unknown>): Promise<Response> =>
  traced(async () => {
    try {
      return Response.json({ data: await work() });
    } catch (error) {
      const body = errorBody(error);
      return Response.json(body, { status: statusOf(body.error.code) });
    }
  });

/** For a route that answers with something other than JSON when it works. */
export const refuse = (error: unknown): Response => {
  const body = errorBody(error);
  return Response.json(body, { status: statusOf(body.error.code) });
};

/** Requiring a JSON content type makes browsers preflight cross-site posts, which blocks CSRF. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new AppError("invalid", "Send JSON with content-type application/json");
  }
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) throw new AppError("invalid", z.prettifyError(parsed.error));
  return parsed.data;
}
