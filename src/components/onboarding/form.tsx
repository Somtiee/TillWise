"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useMemo, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/icons";
import { CATEGORIES } from "@/core/business-categories";
import { COUNTRIES, CURRENCIES, countryOf } from "@/core/countries";

/** The complete form state, built up a step at a time but submitted all at once at the end. */
interface Draft {
  name: string;
  category: string;
  country: string;
  currency: string;
  address: string;
  preferences: { recordLowStock: boolean; approvalMinor: number };
}

const STEPS = ["Name your business", "What do you do?", "Where you trade", "How you like to work"] as const;

export function OnboardingForm({ defaultName, email }: { defaultName: string; email: string }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>({
    name: defaultName,
    category: "",
    country: "NG",
    currency: "NGN",
    address: "",
    preferences: { recordLowStock: true, approvalMinor: 2_000_000 },
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const canNext = useMemo(() => {
    if (step === 0) return draft.name.trim().length >= 2;
    if (step === 1) return Boolean(draft.category);
    if (step === 2) return Boolean(draft.country && draft.currency);
    return true;
  }, [step, draft]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (step < STEPS.length - 1) {
      if (canNext) setStep(step + 1);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const payload: { error?: { message: string }; businessId?: string } = await response.json();
      if (!response.ok || !payload.businessId) throw new Error(payload.error?.message ?? "Something went wrong.");
      router.push("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6">
      <Progress step={step} total={STEPS.length} />
      <div className="relative min-h-80">
        <AnimatePresence mode="wait">
          <motion.section
            key={step}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.22, ease: [0.3, 0.7, 0.3, 1] }}
            className="grid gap-4"
            aria-label={STEPS[step]}
          >
            {step === 0 && <NameStep draft={draft} update={update} email={email} />}
            {step === 1 && <CategoryStep draft={draft} update={update} />}
            {step === 2 && <PlaceStep draft={draft} update={update} />}
            {step === 3 && <WorkStep draft={draft} update={update} />}
          </motion.section>
        </AnimatePresence>
      </div>
      {error && (
        <p role="alert" className="rounded-control border border-danger-soft bg-danger-soft px-4 py-3 text-danger">
          {error}
        </p>
      )}
      <div className="mt-2 flex items-center justify-between gap-3">
        <div>
          {step > 0 ? (
            <button type="button" onClick={() => setStep(step - 1)} className="text-sm text-muted hover:text-ink">
              ← Back
            </button>
          ) : (
            <ButtonLink href="/welcome" variant="ghost" size="sm">
              Sign in with a different account
            </ButtonLink>
          )}
        </div>
        <Button type="submit" variant="primary" size="lg" disabled={!canNext} busy={saving}>
          {step < STEPS.length - 1 ? "Continue" : "Open your business"}
        </Button>
      </div>
    </form>
  );
}

function Progress({ step, total }: { step: number; total: number }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-muted uppercase">
          Step {step + 1} of {total}
        </p>
        <h1 className="display mt-1 text-[clamp(1.6rem,3.5vw,2.25rem)]">{STEPS[step]}</h1>
      </div>
      <ol className="flex gap-1.5" aria-hidden>
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={`h-1.5 w-8 rounded-full transition-colors duration-200 ${
              index < step ? "bg-brand" : index === step ? "bg-brand/80" : "bg-line"
            }`}
          />
        ))}
      </ol>
    </div>
  );
}

function NameStep({ draft, update, email }: { draft: Draft; update: (p: Partial<Draft>) => void; email: string }) {
  return (
    <div className="grid gap-4">
      <p className="text-muted">
        Signed in as <span className="font-semibold text-ink">{email}</span>. What is this business called?
      </p>
      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">Business name</span>
        <input
          value={draft.name}
          onChange={(event) => update({ name: event.target.value })}
          autoFocus
          maxLength={80}
          placeholder="e.g. Kora Provisions"
          className="h-12 w-full rounded-control border border-line-strong/60 bg-surface px-4 text-lg transition-[border-color,box-shadow] focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)] focus:outline-none"
        />
        <span className="text-xs text-muted">You can rename it any time in Settings.</span>
      </label>
    </div>
  );
}

function CategoryStep({ draft, update }: { draft: Draft; update: (p: Partial<Draft>) => void }) {
  return (
    <div>
      <p className="mb-4 text-muted">
        We match the entry screens, defaults and copy to the kind of business you run. Pick what fits best.
      </p>
      <ul className="grid gap-2 @sm:grid-cols-2">
        {CATEGORIES.map((category) => {
          const selected = draft.category === category.value;
          return (
            <li key={category.value}>
              <button
                type="button"
                onClick={() => update({ category: category.value })}
                className={`grow flex w-full items-start gap-3 rounded-control border px-4 py-3 text-left transition-colors ${
                  selected ? "border-brand bg-brand-soft" : "border-line bg-raised hover:border-line-strong"
                }`}
                aria-pressed={selected}
              >
                <Icon name={category.icon as IconName} className={`mt-0.5 size-5 ${selected ? "text-brand" : "text-muted"}`} />
                <span className="flex-1">
                  <span className="block font-semibold">{category.label}</span>
                  <span className="block text-sm text-muted">{category.description}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PlaceStep({ draft, update }: { draft: Draft; update: (p: Partial<Draft>) => void }) {
  return (
    <div className="grid gap-4">
      <p className="text-muted">We use this for dates, number formats and the local currency. You can change it later.</p>
      <div className="grid gap-3 @sm:grid-cols-[1.4fr_1fr]">
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold">Country</span>
          <select
            value={draft.country}
            onChange={(event) => {
              const next = countryOf(event.target.value);
              update({ country: event.target.value, currency: next?.currency ?? draft.currency });
            }}
            className="h-11 rounded-control border border-line-strong/60 bg-surface px-3 focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)] focus:outline-none"
          >
            {COUNTRIES.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold">Currency</span>
          <select
            value={draft.currency}
            onChange={(event) => update({ currency: event.target.value })}
            className="h-11 rounded-control border border-line-strong/60 bg-surface px-3 focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)] focus:outline-none"
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">
          Address <span className="text-muted">(optional)</span>
        </span>
        <textarea
          value={draft.address}
          onChange={(event) => update({ address: event.target.value })}
          rows={3}
          maxLength={400}
          placeholder="Shop number, street, town"
          className="w-full rounded-control border border-line-strong/60 bg-surface px-3 py-2 focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)] focus:outline-none"
        />
      </label>
    </div>
  );
}

function WorkStep({ draft, update }: { draft: Draft; update: (p: Partial<Draft>) => void }) {
  const amount = (draft.preferences.approvalMinor / 100).toFixed(2);
  return (
    <div className="grid gap-4">
      <p className="text-muted">A couple of defaults. We keep them conservative so your money stays safe.</p>
      <div className="rounded-control border border-line bg-raised p-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={draft.preferences.recordLowStock}
            onChange={(event) =>
              update({ preferences: { ...draft.preferences, recordLowStock: event.target.checked } })
            }
            className="mt-1 size-5 accent-[var(--brand)]"
          />
          <span>
            <span className="block font-semibold">Alert me when stock is running low</span>
            <span className="block text-sm text-muted">
              You will see a bell on the overview when a product is at or below its reorder level.
            </span>
          </span>
        </label>
      </div>
      <div className="rounded-control border border-line bg-raised p-4">
        <label className="flex flex-col gap-2 @sm:flex-row @sm:items-end">
          <span className="flex-1">
            <span className="block font-semibold">Owner approves expenses above</span>
            <span className="block text-sm text-muted">
              Staff can record small expenses immediately. Anything above this needs a quick yes from an owner.
            </span>
          </span>
          <span className="flex items-center gap-2">
            <span className="font-mono text-sm text-muted">{draft.currency}</span>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                const next = Math.round(Number.parseFloat(event.target.value || "0") * 100);
                if (Number.isFinite(next) && next >= 0)
                  update({ preferences: { ...draft.preferences, approvalMinor: next } });
              }}
              className="h-11 w-28 rounded-control border border-line-strong/60 bg-surface px-3 text-right tabular-nums focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)] focus:outline-none"
            />
          </span>
        </label>
      </div>
      <p className="text-sm text-muted">
        Settings, team members and tax categories wait for you inside. This takes you there.
      </p>
    </div>
  );
}
