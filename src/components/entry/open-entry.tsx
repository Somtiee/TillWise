"use client";

import type { ComponentProps } from "react";
import { type Entry, offers, useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";

/** A button that opens an entry sheet, for use inside server-rendered pages. It is left out for someone who may not do it. */
export function OpenEntry({ entry, ...rest }: { entry: Entry } & Omit<ComponentProps<typeof Button>, "onClick">) {
  const { openEntry, session } = useUi();
  if (!offers(session, entry)) return null;
  return <Button {...rest} onClick={() => openEntry(entry)} />;
}
