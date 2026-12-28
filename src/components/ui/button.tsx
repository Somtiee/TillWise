"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { Mark } from "@/components/brand";
import { Icon, type IconName } from "@/components/icons";

const VARIANTS = {
  primary: "bg-brand text-on-brand hover:bg-brand-hover",
  secondary: "border border-line bg-raised hover:border-line-strong",
  ghost: "text-muted hover:bg-sunken hover:text-ink",
  danger: "bg-danger-soft text-danger hover:brightness-95",
} as const;

interface Look {
  variant?: keyof typeof VARIANTS;
  size?: "sm" | "md" | "lg";
  icon?: IconName;
}

const SIZES = { sm: "h-9 px-3 text-sm pointer-coarse:h-11", md: "h-11 px-4", lg: "h-12 px-5 text-base" };

const look = ({ variant = "secondary", size = "md" }: Look, className = "") =>
  `press inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-55 ${VARIANTS[variant]} ${SIZES[size]} ${className}`;

export function Button({ variant, size, icon, busy = false, className, children, disabled, ...rest }: ComponentProps<"button"> & Look & { busy?: boolean }) {
  return (
    <button type="button" className={look({ variant, size }, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Mark busy className="size-4" /> : icon && <Icon name={icon} className="size-[1.15em]" />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant, size, icon, className, children, ...rest }: ComponentProps<typeof Link> & Look) {
  return (
    <Link className={look({ variant, size }, className as string)} {...rest}>
      {icon && <Icon name={icon} className="size-[1.15em]" />}
      {children}
    </Link>
  );
}

/** Square icon control. The label is required: it is the only name a screen reader gets. */
export function IconButton({ name, label, className = "", count = 0, ...rest }: ComponentProps<"button"> & { name: IconName; label: string; count?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`press relative inline-flex size-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-sunken hover:text-ink data-[state=open]:bg-sunken data-[state=open]:text-ink pointer-coarse:size-11 ${className}`}
      {...rest}
    >
      <Icon name={name} />
      {count > 0 && (
        <span key={count} aria-hidden className="absolute top-0.5 right-0.5 flex h-4.5 min-w-4.5 animate-[pop-in_300ms_var(--curve-out)] items-center justify-center rounded-full border-2 border-surface bg-danger px-1 text-[0.6875rem] leading-none font-bold text-page">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </button>
  );
}
