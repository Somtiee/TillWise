import { redirect } from "next/navigation";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";

/**
 * Session for a page. `unauthenticated` → welcome (sign-in). `onboarding_required` → /onboarding.
 * Any other AppError also sends them to welcome, where the reason is shown.
 */
export async function pageCtx() {
  try {
    return await getCtx();
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (error.code === "onboarding_required") redirect("/onboarding");
    redirect("/welcome");
  }
}
