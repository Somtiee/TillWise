import { Mark } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-4 px-6 sm:items-center sm:text-center">
      <Mark className="size-14 text-brand" />
      <h1 className="display text-3xl">There is nothing at this address</h1>
      <p className="text-muted">The page may have moved, or the link may be incomplete.</p>
      <ButtonLink href="/" variant="primary">Go to the overview</ButtonLink>
    </main>
  );
}
