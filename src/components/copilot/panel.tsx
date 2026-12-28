"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { Mark } from "@/components/brand";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { useMedia } from "@/components/ui/media";
import { useCopilot } from "./provider";
import { Thread } from "./thread";

/** Docked beside the page on wide screens, where work can carry on. Everywhere else it covers the page like a dialog. */
export function CopilotPanel() {
  const { layer, setLayer } = useUi();
  const { messages, reset } = useCopilot();
  const docked = useMedia("(min-width: 1280px)");
  const phone = !useMedia("(min-width: 640px)");
  const path = usePathname();
  const open = layer === "copilot" && path !== "/copilot";
  return (
    <Dialog.Root open={open} modal={!docked} onOpenChange={(next) => setLayer(next ? "copilot" : null)}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            {!docked && (
              <Dialog.Overlay asChild forceMount>
                <motion.div className="fixed inset-0 z-50 bg-[#0a0d22]/55" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
              </Dialog.Overlay>
            )}
            <Dialog.Content asChild forceMount aria-describedby={undefined} onInteractOutside={(event) => docked && event.preventDefault()}>
              <motion.aside
                className="fixed inset-x-0 bottom-0 z-50 flex h-[94dvh] flex-col rounded-t-sheet bg-raised shadow-pop outline-none sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:h-auto sm:w-[25rem] sm:rounded-none sm:border-l sm:border-line xl:z-30 xl:shadow-none"
                initial={phone ? { y: "100%" } : { x: "100%" }}
                animate={{ x: 0, y: 0, transition: { type: "spring", stiffness: 340, damping: 36 } }}
                exit={{ ...(phone ? { y: "100%" } : { x: "100%" }), transition: { duration: 0.24, ease: [0.55, 0, 0.8, 0.4] } }}
              >
                <header className="flex h-(--topbar) shrink-0 items-center gap-2.5 border-b border-line pr-2 pl-4 sm:pl-5">
                  <Mark className="size-6 text-brand" />
                  <Dialog.Title className="flex-1 text-[1.0625rem] font-semibold">Copilot</Dialog.Title>
                  {messages.length > 0 && <Button variant="ghost" size="sm" onClick={reset}>New chat</Button>}
                  <Link href="/copilot" className="press rounded-control px-2.5 py-2 text-sm font-semibold text-muted hover:bg-sunken hover:text-ink">Full page</Link>
                  <Dialog.Close asChild><IconButton name="close" label="Close copilot" /></Dialog.Close>
                </header>
                <div className="min-h-0 flex-1"><Thread /></div>
              </motion.aside>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
