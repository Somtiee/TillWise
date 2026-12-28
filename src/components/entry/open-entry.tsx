"use client";

import type { ComponentProps } from "react";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";

/** A button that opens an entry sheet, for use inside server-rendered pages. */
export function OpenEntry({ entry, ...rest }: { entry: Entry } & Omit<ComponentProps<typeof Button>, "onClick">) {
  const { openEntry } = useUi();
  return <Button {...rest} onClick={() => openEntry(entry)} />;
}
