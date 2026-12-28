import { redirect } from "next/navigation";
import { Mark, Wordmark } from "@/components/brand";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";

export const dynamic = "force-dynamic";

export default async function Welcome() {
  const reason = await getCtx().then(
    () => null,
    (error: unknown) => {
      if (error instanceof AppError) return error.message;
      throw error;
    },
  );
  if (!reason) redirect("/");
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col justify-between gap-12 bg-till px-6 pt-8 pb-10 text-on-till sm:px-12 lg:py-12">
        <Wordmark className="h-4 w-auto self-start" />
        <div className="flex items-end gap-6">
          <h1 className="display max-w-[14ch] text-[clamp(2.25rem,6vw,4.5rem)] leading-[1.02]">Your AI Business Operations Manager.</h1>
          <Mark className="hidden w-40 shrink-0 xl:block" />
        </div>
        <p className="max-w-[46ch] text-white/85">Sales, stock, money and paperwork in one place, with a copilot that works from your records and asks before it changes them.</p>
      </div>
      <div className="flex flex-col justify-center gap-4 px-6 py-10 sm:px-12">
        <h2 className="display text-2xl">Sign in</h2>
        <p role="status" className="max-w-md rounded-control bg-warn-soft px-4 py-3 text-warn">{reason}.</p>
      </div>
    </main>
  );
}
