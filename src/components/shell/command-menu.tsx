"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { type ReactNode, useEffect, useState } from "react";
import { query } from "@/client/api";
import { useCopilot } from "@/components/copilot/provider";
import { Icon, type IconName } from "@/components/icons";
import { Mark } from "@/components/brand";
import { navFor } from "./nav";
import { NavIcon } from "./sidebar";
import { type Entry, useUi } from "./ui-state";

interface Found {
  products: { id: string; name: string; onHand: string; unit: string }[];
  customers: { id: string; name: string; balance: { minor: number; display: string } }[];
}
const NOTHING: Found = { products: [], customers: [] };

const ACTIONS: { entry: Entry; label: string; icon: IconName; manager?: boolean }[] = [
  { entry: { kind: "sale" }, label: "Record a sale", icon: "transactions" },
  { entry: { kind: "expense" }, label: "Add an expense", icon: "out" },
  { entry: { kind: "receive" }, label: "Receive stock", icon: "truck", manager: true },
  { entry: { kind: "transfer" }, label: "Move money between accounts", icon: "switch", manager: true },
  { entry: { kind: "customer" }, label: "Add a customer", icon: "customers" },
  { entry: { kind: "product" }, label: "Add a product", icon: "inventory", manager: true },
];

function Item({ value, onSelect, children }: { value: string; onSelect: () => void; children: ReactNode }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 transition-colors duration-100 data-[selected=true]:bg-brand-soft data-[selected=true]:text-brand">
      {children}
    </Command.Item>
  );
}

const group = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-sm [&_[cmdk-group-heading]]:text-muted";

/** Global search. Pages and actions match instantly; products and customers come from the live records. */
export function CommandMenu() {
  const { layer, setLayer, openEntry, session } = useUi();
  const { ask } = useCopilot();
  const router = useRouter();
  const [text, setText] = useState("");
  const [found, setFound] = useState(NOTHING);
  const [searching, setSearching] = useState(false);
  const open = layer === "search";
  const term = text.trim();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const typing = (event.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]");
      const shortcut = (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing);
      if (!shortcut) return;
      event.preventDefault();
      setLayer("search");
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setLayer]);

  useEffect(() => {
    if (term.length < 2) {
      setFound(NOTHING);
      setSearching(false);
      return;
    }
    const abort = new AbortController();
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const [products, customers] = await Promise.all([
          query<Found["products"]>("list_products", { search: term, limit: 5 }, abort.signal),
          query<Found["customers"]>("list_customers", { search: term, limit: 5 }, abort.signal),
        ]);
        if (!abort.signal.aborted) setFound({ products, customers });
      } catch {
        if (!abort.signal.aborted) setFound(NOTHING);
      } finally {
        if (!abort.signal.aborted) setSearching(false);
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term]);

  function close() {
    setLayer(null);
    setText("");
  }
  const go = (href: string) => {
    close();
    router.push(href);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? setLayer("search") : close())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-[fade_140ms_reverse_forwards] data-[state=open]:animate-[fade_180ms]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="pop fixed inset-x-3 top-3 z-50 mx-auto max-w-xl overflow-hidden rounded-sheet border border-line bg-raised shadow-pop outline-none sm:top-[14vh]"
        >
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <Command label="Search" loop>
            <div className="flex items-center gap-3 border-b border-line px-4">
              {searching ? <Mark busy className="size-5 text-brand" /> : <Icon name="search" className="size-5 text-muted" />}
              <Command.Input value={text} onValueChange={setText} placeholder="Search products, customers and pages" className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted" />
              <Dialog.Close className="press rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-ink">Esc</Dialog.Close>
            </div>
            <Command.List className="max-h-[min(26rem,60dvh)] overflow-y-auto p-2">
              {term && (
                <Command.Group className={group} forceMount>
                  <Command.Item
                    forceMount
                    value={`ask ${term}`}
                    onSelect={() => {
                      setText("");
                      ask(term);
                    }}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 data-[selected=true]:bg-brand-soft data-[selected=true]:text-brand"
                  >
                    <Mark className="size-5 shrink-0" />
                    <span className="min-w-0 truncate">Ask the copilot &ldquo;{term}&rdquo;</span>
                  </Command.Item>
                </Command.Group>
              )}
              {found.products.length > 0 && (
                <Command.Group heading="Products" className={group}>
                  {found.products.map((item) => (
                    <Item key={item.id} value={`${item.name} product ${item.id}`} onSelect={() => go(`/inventory/${item.id}`)}>
                      <Icon name="inventory" />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      <span className="text-sm text-muted">{item.onHand} {item.unit}</span>
                    </Item>
                  ))}
                </Command.Group>
              )}
              {found.customers.length > 0 && (
                <Command.Group heading="Customers" className={group}>
                  {found.customers.map((item) => (
                    <Item key={item.id} value={`${item.name} customer ${item.id}`} onSelect={() => go(`/customers?q=${encodeURIComponent(item.name)}`)}>
                      <Icon name="user" />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {item.balance.minor > 0 && <span className="text-sm text-muted">owes {item.balance.display}</span>}
                    </Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Do something" className={group}>
                {ACTIONS.filter((action) => !action.manager || session.isManager).map((action) => (
                  <Item key={action.label} value={action.label} onSelect={() => { close(); openEntry(action.entry); }}>
                    <Icon name={action.icon} />
                    {action.label}
                  </Item>
                ))}
              </Command.Group>
              <Command.Group heading="Go to" className={group}>
                {[...navFor(session.isManager), { href: "/approvals", label: "Approvals", icon: "approvals" as const }].map((item) => (
                  <Item key={item.href} value={item.label} onSelect={() => go(item.href)}>
                    <NavIcon name={item.icon} />
                    {item.label}
                  </Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
