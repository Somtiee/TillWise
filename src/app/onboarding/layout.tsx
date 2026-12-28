import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { requireIdentity } from "@/auth/session";
import { businessesOf } from "@/modules/business";

export const dynamic = "force-dynamic";

/**
 * Anyone who reaches an onboarding screen must be signed in and must not already belong to a
 * business. Both checks run here so each step component can stay focused on its one job.
 */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const { userId } = await requireIdentity();
  const memberships = await businessesOf(userId);
  if (memberships.length > 0) redirect("/");
  return (
    <div className="min-h-dvh bg-page">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Wordmark className="h-3.5 w-auto" />
        <form action="/api/auth/signout" method="post">
          <button type="submit" className="text-sm text-muted hover:text-ink">
            Sign out
          </button>
        </form>
      </header>
      <main className="@container mx-auto max-w-5xl px-6 pt-4 pb-16 sm:pt-10">{children}</main>
    </div>
  );
}
