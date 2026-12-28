"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

export type Entry =
  | { kind: "sale" }
  | { kind: "expense" }
  | { kind: "customer" }
  | { kind: "product" }
  | { kind: "payment"; customer: { id: string; name: string; owes: string } }
  | { kind: "count"; product: { id: string; name: string; unit: string; onHand: string } };

export interface Session {
  businessName: string;
  currency: string;
  /** Today's date where the business trades. */
  today: string;
  isOwner: boolean;
  isManager: boolean;
}

type Layer = "nav" | "actions" | "search" | "copilot" | null;

interface UiState {
  session: Session;
  /** Only one layer is open at a time, so sheets never stack up on a phone. */
  layer: Layer;
  setLayer: (layer: Layer) => void;
  entry: Entry | null;
  openEntry: (entry: Entry | null) => void;
}

const Context = createContext<UiState | null>(null);

export function UiProvider({ session, children }: { session: Session; children: ReactNode }) {
  const [layer, setLayer] = useState<Layer>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const value = useMemo<UiState>(
    () => ({
      session,
      layer,
      setLayer,
      entry,
      openEntry(next) {
        if (next) setLayer((current) => (current === "copilot" ? current : null));
        setEntry(next);
      },
    }),
    [session, layer, entry],
  );
  return <Context value={value}>{children}</Context>;
}

export function useUi(): UiState {
  const state = useContext(Context);
  if (!state) throw new Error("useUi needs UiProvider");
  return state;
}
