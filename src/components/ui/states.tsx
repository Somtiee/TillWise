import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";

const TONES = {
  neutral: "bg-sunken text-muted",
  brand: "bg-brand-soft text-brand",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
} as const;

export function Chip({ tone = "neutral", icon, children }: { tone?: keyof typeof TONES; icon?: IconName; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${TONES[tone]}`}>
      {icon && <Icon name={icon} className="size-3.5" />}
      {children}
    </span>
  );
}

/** A blank receipt: says what will appear here and offers the first step. */
export function Empty({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      <span className="overflow-hidden">
        <span className="torn flex h-20 w-16 animate-[print_800ms_var(--curve-print)_250ms_backwards] items-center justify-center bg-brand-soft pb-2 text-brand">
          <Icon name={icon} className="size-6" />
        </span>
      </span>
      <p className="mt-4 font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-[42ch] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/**
 * Everything inside is presentation data from src/sample. The hatched frame and the label keep it from ever
 * being mistaken for the business's own records. `showcase` is for the public page, where there are no records
 * to confuse it with: the label stays and the frame goes.
 */
export function SampleFrame({ module, showcase = false, className = "", children }: { module: string; showcase?: boolean; className?: string; children: ReactNode }) {
  if (showcase) {
    return (
      <section aria-label={`Sample ${module}`} className={className}>
        {children}
        <p className="mt-4 text-sm opacity-75">Sample data from an invented shop.</p>
      </section>
    );
  }
  return (
    <section
      aria-label={`Sample ${module}`}
      className="rise rounded-card border border-dashed border-line-strong p-2 sm:p-3"
      style={{ "--i": 1, background: "repeating-linear-gradient(135deg, var(--sunken) 0 6px, transparent 6px 14px)" } as React.CSSProperties}
    >
      <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-control bg-page px-3 py-2 text-sm sm:mb-3">
        <Chip tone="warn" icon="alert">Sample data</Chip>
        <span>This previews {module}. None of it is your business&rsquo;s records, and nothing here can be saved yet.</span>
      </p>
      {children}
    </section>
  );
}
