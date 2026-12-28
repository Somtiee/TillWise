import { Page } from "@/components/shell/page";
import { Skeleton } from "@/components/ui/states";

export default function Loading() {
  return (
    <Page>
      <div role="status" aria-label="Loading">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="mt-3 h-5 w-72 max-w-full" />
        <div className="mt-6 grid gap-4 @4xl:grid-cols-3">
          <Skeleton className="h-72 rounded-card!" />
          <Skeleton className="h-72 rounded-card! @4xl:col-span-2" />
        </div>
        <Skeleton className="mt-4 h-56 rounded-card!" />
      </div>
    </Page>
  );
}
