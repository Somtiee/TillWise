"use client";

import { useEffect, useState } from "react";
import { Mark, Wordmark } from "@/components/brand";
import { useTheme } from "@/components/shell/theme";
import { IconButton } from "@/components/ui/button";
import { useMedia } from "@/components/ui/media";

const LINKS = [
  { href: "#overview", label: "Overview" },
  { href: "#connected", label: "One record" },
  { href: "#paperwork", label: "Paperwork" },
  { href: "#copilot", label: "Copilot" },
  { href: "#reports", label: "Reports" },
  { href: "#start", label: "How it works" },
];

const CONTROL = "text-inherit! hover:bg-current/12! hover:text-inherit!";

export function LandingHeader({ signIn }: { signIn: string }) {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const systemDark = useMedia("(prefers-color-scheme: dark)");
  const dark = theme === "dark" || (theme === "system" && systemDark);

  useEffect(() => {
    const update = () => setSolid(scrollY > 24);
    update();
    addEventListener("scroll", update, { passive: true });
    return () => removeEventListener("scroll", update);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header data-solid={solid || open} className="landing-header fixed inset-x-0 top-0 z-40 pt-[env(safe-area-inset-top)]">
      <div className="landing-grid flex h-16 items-center gap-2">
        <a href="#top" aria-label="TILLWISE, back to the top" className="mr-auto flex items-center gap-2.5 py-2">
          <Mark className="size-6" />
          <Wordmark className="h-3.5 w-auto" />
        </a>
        <nav aria-label="On this page" className="mr-4 hidden gap-6 lg:flex">
          {LINKS.map((link) => <a key={link.href} href={link.href} className="landing-link">{link.label}</a>)}
        </nav>
        <IconButton
          name={dark ? "sun" : "moon"}
          label={dark ? "Use the light theme" : "Use the dark theme"}
          className={CONTROL}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setTheme(dark ? "light" : "dark", { x: box.left + box.width / 2, y: box.top + box.height / 2 });
          }}
        />
        <a href={signIn} className="press hidden h-10 items-center rounded-control border border-current/35 px-4 font-semibold hover:border-current sm:flex">Sign in</a>
        <IconButton name={open ? "close" : "menu"} label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="landing-menu" className={`${CONTROL} -mr-2 lg:hidden`} onClick={() => setOpen(!open)} />
      </div>
      <div id="landing-menu" className="landing-menu lg:hidden" data-open={open} inert={!open}>
        <nav aria-label="On this page" className="min-h-0 overflow-hidden">
          <ul className="landing-grid border-t border-line py-3">
            {LINKS.map((link) => (
              <li key={link.href}><a href={link.href} onClick={() => setOpen(false)} className="display block py-3 text-2xl">{link.label}</a></li>
            ))}
            <li className="pt-3 pb-2 sm:hidden"><a href={signIn} className="press flex h-12 items-center justify-center rounded-control bg-brand font-semibold text-on-brand">Sign in</a></li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
