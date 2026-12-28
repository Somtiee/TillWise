"use client";

import { useEffect, useState } from "react";
import { Mark } from "@/components/brand";

/**
 * The one way in. A plain anchor on purpose: the route behind it starts a sign-in and sets a cookie, so the
 * framework must never prefetch it.
 */
export function GoogleButton({ href, className = "", children = "Continue with Google" }: { href: string; className?: string; children?: string }) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // The browser may restore this page from memory when someone comes back from Google.
    const reset = () => setLeaving(false);
    addEventListener("pageshow", reset);
    return () => removeEventListener("pageshow", reset);
  }, []);
  return (
    <a
      href={href}
      data-testid="continue-with-google"
      aria-busy={leaving || undefined}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) setLeaving(true);
      }}
      className={`press inline-flex h-13 items-center justify-center gap-3 rounded-control bg-white px-5 text-base font-semibold whitespace-nowrap text-paper-ink shadow-pop hover:-translate-y-0.5 focus-visible:outline-current ${className}`}
    >
      {leaving ? <Mark busy className="size-5 text-till" /> : <GoogleGlyph />}
      {leaving ? "Opening Google" : children}
    </a>
  );
}

/** Google's own mark, in Google's own colours, as their sign-in guidelines ask. */
function GoogleGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5">
      <path fill="#4285F4" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#34A853" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#FBBC04" d="M12.717 28.054A12 12 0 0 1 12 24c0-1.88.43-3.66 1.2-5.24l-6.7-5A19.9 19.9 0 0 0 4 24c0 3.27.79 6.35 2.195 9.079z" />
      <path fill="#EA4335" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
    </svg>
  );
}
