import { type ReactNode, ViewTransition } from "react";

const MOVES = { "go-next": "go-next", "go-prev": "go-prev", default: "none" };

/** Wraps a page's content so navigation slides it in the direction of travel. The shell around it stays still. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={MOVES} exit={MOVES} default="none">
      <div className="h-full">{children}</div>
    </ViewTransition>
  );
}
