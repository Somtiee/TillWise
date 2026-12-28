"use client";

import { AnimatePresence, motion, useDragControls } from "motion/react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { IconButton } from "./button";
import { useMedia } from "./media";

const SPRING = { type: "spring", stiffness: 420, damping: 38, mass: 0.9 } as const;

/** A dialog on larger screens. On a phone it rises from the bottom and can be pulled down to close. */
export function Sheet({ open, onOpenChange, title, description, children, footer }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const wide = useMedia("(min-width: 640px)");
  const drag = useDragControls();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-[#0a0d22]/55"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.2 } }}
                exit={{ opacity: 0, transition: { duration: 0.16 } }}
              />
            </Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
              <Dialog.Content asChild forceMount {...(description ? {} : { "aria-describedby": undefined })}>
                <motion.div
                  className="pointer-events-auto flex max-h-[92dvh] w-full flex-col rounded-t-sheet bg-raised shadow-pop outline-none sm:max-h-[86dvh] sm:max-w-lg sm:rounded-sheet"
                  initial={wide ? { opacity: 0, y: 28, scale: 0.96 } : { y: "100%" }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING }}
                  exit={wide ? { opacity: 0, y: 12, scale: 0.98, transition: { duration: 0.15 } } : { y: "100%", transition: { duration: 0.22, ease: [0.55, 0, 0.8, 0.4] } }}
                  drag={wide ? false : "y"}
                  dragControls={drag}
                  dragListener={false}
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.9 }}
                  onDragEnd={(_, info) => {
                    if (info.offset.y > 110 || info.velocity.y > 600) onOpenChange(false);
                  }}
                >
                  <div
                    className="flex justify-center pt-2.5 pb-1 sm:hidden"
                    style={{ touchAction: "none" }}
                    onPointerDown={(event) => drag.start(event)}
                  >
                    <span className="h-1 w-10 rounded-full bg-line-strong/60" />
                  </div>
                  <header className="flex items-start justify-between gap-4 px-5 pt-1 pb-3 sm:pt-5">
                    <div className="min-w-0">
                      <Dialog.Title className="display text-xl leading-tight">{title}</Dialog.Title>
                      {description && <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description>}
                    </div>
                    <Dialog.Close asChild>
                      <IconButton name="close" label="Close" className="-mt-1 -mr-2" />
                    </Dialog.Close>
                  </header>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">{children}</div>
                  {footer && <footer className="border-t border-line px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</footer>}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
