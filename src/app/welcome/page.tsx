import { redirect } from "next/navigation";
import { Mark, Wordmark } from "@/components/brand";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { getIdentity } from "@/auth/session";
import { inDevMode, workosConfigured } from "@/auth/provider";

export const dynamic = "force-dynamic";

/** Public page. Anyone can see this; it is the only entry the sign-out link leads to. */
export default async function Welcome({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const identity = await getIdentity();
  if (identity) redirect("/");
  const { reason } = await searchParams;
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="flex flex-col justify-between gap-12 bg-till px-6 pt-8 pb-10 text-on-till sm:px-12 lg:py-12">
        <Wordmark className="h-4 w-auto self-start" />
        <div className="flex items-end gap-6">
          <h1 className="display max-w-[14ch] text-[clamp(2.25rem,6vw,4.5rem)] leading-[1.02]">
            Your AI Business Operations Manager.
          </h1>
          <Mark className="hidden w-40 shrink-0 xl:block" />
        </div>
        <p className="max-w-[46ch] text-white/85">
          Sales, stock, money and paperwork in one place, with a copilot that works from your records and asks before
          it changes them.
        </p>
      </aside>
      <SignInPanel ready={inDevMode() || workosConfigured()} devMode={inDevMode()} reason={reason ?? null} />
    </main>
  );
}
