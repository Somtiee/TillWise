import { redirect } from "next/navigation";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";

/** Session for a page. People without one are sent to /welcome, which explains why. */
export async function pageCtx() {
  const ctx = await getCtx().catch((error: unknown) => {
    if (error instanceof AppError) return null;
    throw error;
  });
  return ctx ?? redirect("/welcome");
}
