import Link from "next/link";
import type { Ctx } from "@/core/context";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/approvals", label: "Approvals" },
];

export function Shell({ ctx, current, children }: { ctx: Ctx; current: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-12">
      <header className="flex items-center justify-between gap-4 py-4">
        <div className="min-w-0">
          <p className="truncate font-semibold">{ctx.business.name}</p>
          <p className="text-sm text-muted">TILLWISE</p>
        </div>
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:static sm:gap-1 sm:border-0 sm:bg-transparent sm:pb-0"
        >
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={link.href === current ? "page" : undefined}
              className="flex min-h-12 flex-1 items-center justify-center px-4 text-muted aria-[current]:font-semibold aria-[current]:text-brand sm:min-h-10"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      <main>{children}</main>
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-surface p-4 sm:p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}
