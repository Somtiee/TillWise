import { notFound } from "next/navigation";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { type Query, runQuery } from "@/core/operations";

/** Reads one record for its own page. Something missing, malformed or belonging to another business is simply not there. */
export async function readOr404<T>(ctx: Ctx, query: Query, input: object): Promise<T> {
  try {
    return (await runQuery(ctx, query, input)) as T;
  } catch (error) {
    if (error instanceof AppError && ["not_found", "invalid", "forbidden"].includes(error.code)) notFound();
    throw error;
  }
}
