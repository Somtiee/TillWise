"use client";

import { useRefreshWhile } from "./vault";

/** Brings a page up to date while its document is being read. */
export function Watching({ on }: { on: boolean }) {
  useRefreshWhile(on);
  return null;
}
