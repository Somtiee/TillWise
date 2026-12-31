/**
 * One line of JSON for each thing worth knowing: easy to read, easy to search. Names, ids, times and outcomes only. What a
 * person typed, a document says or a record holds is never logged.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const request = new AsyncLocalStorage<{ id: string }>();

/** Everything logged inside `work` carries the same id, so one request can be followed from start to end. */
export const withRequest = <T>(id: string, work: () => Promise<T>) => request.run({ id }, work);
export const requestId = () => request.getStore()?.id;

/** The message and where it came from. The database puts a query's values in its message, so those are cut off. */
function plain(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error).slice(0, 300) };
  const cause = error.cause instanceof Error ? error.cause.message.slice(0, 300) : undefined;
  return { name: error.name, message: error.message.split("\nparams:")[0]!.slice(0, 500), ...(cause && { cause }), at: error.stack?.split("\n").filter((line) => line.trim().startsWith("at ")).slice(0, 4).map((line) => line.trim()) };
}

export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): void {
  const { error, ...rest } = fields;
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, request: requestId(), ...rest, ...(error !== undefined && { error: plain(error) }) });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.info)(line);
}
