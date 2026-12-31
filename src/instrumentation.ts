/** Next.js calls these: once when the server starts, and for every error a page or a route did not expect. */
import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./core/startup")).startup();
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("./core/log");
  log("error", "page failed", { path: request.path.split("?")[0], method: request.method, route: context.routePath, digest: (error as { digest?: string }).digest, error });
};
