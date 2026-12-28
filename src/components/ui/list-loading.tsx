import { Page } from "@/components/shell/page";
import { Skeleton } from "./states";

/** Stands in for a page that is mostly one list, in the same places the real one will appear. */
export function ListLoading() {
  return (
    <Page>
      <div role="status" aria-label="Loading">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="mt-3 h-5 w-80 max-w-full" />
        <Skeleton className="mt-6 h-11 w-full max-w-md" />
        <div className="mt-4 divide-y divide-line rounded-card border border-line bg-surface">
          {[56, 40, 64, 48, 36, 60, 44].map((width) => (
            <div key={width} className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
              <Skeleton className="size-9 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2" style={{ maxWidth: `${width / 4}rem` }}><Skeleton className="h-4" /><Skeleton className="h-3 w-2/3" /></div>
              <Skeleton className="h-5 w-20 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  );
}
