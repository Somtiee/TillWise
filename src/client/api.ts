"use client";

import type { Outcome } from "@/core/operations";

export class ApiError extends Error {}

async function read<T>(request: Promise<Response>): Promise<T> {
  let response: Response;
  try {
    response = await request;
  } catch {
    throw new ApiError("No connection. Check your network and try again.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(body?.error?.message ?? "Something went wrong. Try again.");
  return body.data as T;
}

/** For the routes that are not one query or one command, such as starting an import. */
export const post = <T>(path: string, body: unknown = {}, key: string = crypto.randomUUID()) => read<T>(fetch(path, json(body, { "idempotency-key": key })));

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

export const query = <T>(name: string, input: unknown = {}, signal?: AbortSignal) =>
  read<T>(fetch(`/api/queries/${name}?input=${encodeURIComponent(JSON.stringify(input))}`, { signal }));

/** Pass the same key when repeating the same request, so a retry can never record it twice. */
export const command = (name: string, input: unknown, key: string) =>
  read<Outcome>(fetch(`/api/commands/${name}`, json(input, { "idempotency-key": key })));

export const decide = (id: string, decision: "approve" | "reject") =>
  read<unknown>(fetch(`/api/approvals/${id}`, json({ decision })));

export const switchBusiness = (businessId: string) => read<{ name: string }>(fetch("/api/workspace", json({ businessId })));

/** `fresh` sets the current demo shop aside and makes a new one. */
export const openDemo = (fresh = false) => read<{ name: string }>(fetch("/api/workspace/demo", json({ fresh })));
