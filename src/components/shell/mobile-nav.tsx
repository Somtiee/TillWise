"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand";
import { Icon, type IconName } from "@/components/icons";
import { IconButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { direction, isCurrent, NAV } from "./nav";
import { NavIcon, NavList } from "./sidebar";
import { useUi } from "./ui-state";

/** The full menu on phones and tablets. Slides from the left and can be pushed back. */
export function NavDrawer({ switcher }: { switcher: ReactNode }) {
  const { layer, setLayer } = useUi();
  const open = layer === "nav";
  const close = () => setLayer(null);
  return (
    <Dialog.Root open={open} onOpenChange={(next) => setLayer(next ? "nav" : null)}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-50 bg-scrim lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.div
                className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,86vw)] flex-col bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-pop outline-none lg:hidden"
                initial={{ x: "-100%" }}
                animate={{ x: 0, transition: { type: "spring", stiffness: 380, damping: 38 } }}
                exit={{ x: "-100%", transition: { duration: 0.2, ease: [0.55, 0, 0.8, 0.4] } }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={{ left: 0.8, right: 0 }}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -80 || info.velocity.x < -500) close();
                }}
              >
                <Dialog.Title className="sr-only">Menu</Dialog.Title>
                <div className="flex h-(--topbar) items-center justify-between pr-2 pl-5">
                  <Logo />
                  <Dialog.Close asChild><IconButton name="close" label="Close menu" /></Dialog.Close>
                </div>
                <div className="px-3 pt-1 pb-3">{switcher}</div>
                <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4"><NavList onNavigate={close} /></div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

const TABS = ["/", "/transactions", null, "/inventory", "/copilot"].map((href) => (href ? NAV.find((item) => item.href === href)! : null));

/** Thumb-reach navigation, with the till's own action in the middle. */
export function TabBar() {
  const path = usePathname();
  const { layer, setLayer } = useUi();
  const active = layer === "actions";
  const current = TABS.findIndex((tab) => tab && isCurrent(tab.href, path));
  return (
    <nav aria-label="Quick navigation" className="print:hidden fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="relative mx-auto grid h-(--tabbar) max-w-lg grid-cols-5">
        <li aria-hidden className={`pointer-events-none absolute top-0 left-0 flex w-1/5 justify-center transition-[transform,opacity] duration-350 ease-out ${current < 0 ? "opacity-0" : ""}`} style={{ transform: `translateX(${Math.max(current, 0) * 100}%)` }}>
          <span className="h-[3px] w-9 bg-brand" />
        </li>
        {TABS.map((tab) =>
          tab ? (
            <li key={tab.href}>
              <Link
                href={tab.href}
                transitionTypes={direction(path, tab.href)}
                aria-current={isCurrent(tab.href, path) ? "page" : undefined}
                className={`press relative flex h-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-semibold ${isCurrent(tab.href, path) ? "text-brand" : "text-muted"}`}
              >
                <NavIcon name={tab.icon} className="size-[1.4rem]" />
                {tab.label.replace("AI ", "")}
              </Link>
            </li>
          ) : (
            <li key="add" className="flex items-center justify-center">
              <button
                type="button"
                aria-label="Add or record"
                aria-expanded={active}
                onClick={() => setLayer("actions")}
                className="press flex size-13 -translate-y-1.5 items-center justify-center rounded-[1.1rem] bg-brand text-on-brand shadow-pop"
              >
                <Icon name="plus" className={`size-6 transition-transform duration-300 ease-out ${active ? "rotate-45" : ""}`} />
              </button>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}

/** The things people reach for on a phone. */
export function QuickActions() {
  const { layer, setLayer, openEntry, session } = useUi();
  const router = useRouter();
  const go = (href: string) => {
    setLayer(null);
    router.push(href);
  };
  const actions: { label: string; note: string; icon: IconName | "mark"; run: () => void }[] = [
    { label: "Say what happened", note: "Speak, and the copilot drafts the entry", icon: "mic", run: () => { if (typeof window !== "undefined") sessionStorage.setItem("voice:open", "1"); go("/copilot"); } },
    { label: "Record a sale", note: "Stock and balances update with it", icon: "transactions", run: () => openEntry({ kind: "sale" }) },
    { label: "Add an expense", note: "Fuel, rent, salaries, supplies", icon: "out", run: () => openEntry({ kind: "expense" }) },
    ...(session.isManager ? [{ label: "Receive stock", note: "Goods that arrived, paid for or not", icon: "truck" as const, run: () => openEntry({ kind: "receive" }) }] : []),
    { label: "Check stock", note: "What is on hand and running low", icon: "inventory", run: () => go("/inventory") },
    { label: "Upload a document", note: "Receipts, invoices and quotations", icon: "upload", run: () => go("/documents") },
    { label: "Ask the copilot", note: "Questions, or have it draft an entry", icon: "mark", run: () => go("/copilot") },
  ];
  return (
    <Sheet open={layer === "actions"} onOpenChange={(open) => setLayer(open ? "actions" : null)} title="What happened?">
      <ul className="-mx-2">
        {actions.map((action, index) => (
          <li key={action.label} className="rise" style={{ "--i": index + 1 } as React.CSSProperties}>
            <button type="button" onClick={action.run} className="press flex w-full items-center gap-3.5 rounded-card px-2 py-2.5 text-left hover:bg-sunken">
              <span className={`flex size-11 shrink-0 items-center justify-center rounded-control ${index < 2 ? "bg-brand text-on-brand" : "bg-brand-soft text-brand"}`}><NavIcon name={action.icon} /></span>
              <span className="min-w-0">
                <span className="block font-semibold">{action.label}</span>
                <span className="block text-sm text-muted">{action.note}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
