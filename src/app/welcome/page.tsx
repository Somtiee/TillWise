import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { inDevMode, workosConfigured } from "@/auth/provider";
import { getIdentity } from "@/auth/session";
import { SignInNotice } from "@/components/auth/sign-in-notice";
import { Mark, Wordmark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { GoogleButton } from "@/components/landing/google-button";
import { Guilloche } from "@/components/landing/guilloche";
import { LandingHeader } from "@/components/landing/header";
import { HeroScene } from "@/components/landing/hero-scene";
import { Paperwork } from "@/components/landing/paperwork";
import { parseTheme, THEME_COOKIE } from "@/components/shell/preferences";
import { ThemeProvider } from "@/components/shell/theme";
import { Chip, SampleFrame } from "@/components/ui/states";
import { cashDays, day, owing, paper, reports, stock } from "@/sample/landing";
import "@/components/landing/landing.css";

const CommandCentre = dynamic(() => import("@/components/landing/command-centre").then((module) => module.CommandCentre));
const CopilotDemo = dynamic(() => import("@/components/landing/copilot-demo").then((module) => module.CopilotDemo));
const ReportStack = dynamic(() => import("@/components/landing/report-stack").then((module) => module.ReportStack));

export const metadata: Metadata = {
  title: { absolute: "TILLWISE · Your AI Business Operations Manager" },
  description: "Sales, stock, money and paperwork in one place. Meet the AI operations manager that understands your business and helps you stay in control.",
};

/** The public page, and where signing out leads. People who are already signed in go straight to their business. */
export default async function Welcome({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  if (await getIdentity()) redirect("/");
  const { reason } = await searchParams;
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const ready = inDevMode() || workosConfigured();
  const signIn = !ready ? "/welcome?reason=no-provider" : inDevMode() ? "/" : "/api/auth/sign-in";
  return (
    <ThemeProvider initial={theme}>
      <div id="top" className="landing">
        <a href="#main" className="sr-only z-50 rounded-control bg-surface px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
        <LandingHeader signIn={signIn} />
        <main id="main">
          <Hero signIn={signIn} ready={ready} reason={reason ?? null} />

          <section id="overview" className="landing-grid pt-24 pb-24 lg:pt-32 lg:pb-32">
            <Heading title="Open it in the morning and know where you stand.">
              The overview adds up the day as it happens, from the sales and expenses you record.
            </Heading>
            <CommandCentre days={cashDays()} owing={owing} stock={stock} />
          </section>

          <section id="connected" className="border-y border-line bg-surface py-24 lg:py-32">
            <div className="landing-grid">
              <Heading title="Write it down once. Every book agrees.">
                One sale takes stock off the shelf, adds to what a customer owes and moves the profit in the same moment.
              </Heading>
              <Copies />
            </div>
          </section>

          <section id="paperwork" className="bg-slip py-24 lg:py-32">
            <div className="landing-grid">
              <Heading title="The shoebox of invoices, finally read." soon>
                Photograph an invoice or drop in a PDF. TILLWISE will file it, pull out what matters and answer questions about it later.
              </Heading>
              <Paperwork paper={paper} />
            </div>
          </section>

          <section id="copilot" className="bg-till-slot py-24 text-on-till lg:py-32">
            <div className="landing-grid">
              <Heading title="Ask it like you would ask your manager." light>
                Answers are worked out from your records and show the figures behind them. Anything that touches money or stock waits for a person.
              </Heading>
              <CopilotDemo day={day} owing={owing} />
            </div>
          </section>

          <section id="reports" className="landing-grid py-24 lg:py-32">
            <Heading title="Reports you can hand to someone." soon>
              For your accountant, your bank or a customer who disputes a balance. Printed or exported, with every line traceable to a record.
            </Heading>
            <ReportStack reports={reports} />
          </section>

          <Start />
          <Closing signIn={signIn} />
        </main>
        <footer className="bg-till-slot py-8 text-on-till">
          <div className="landing-grid flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <Wordmark className="h-3.5 w-auto" />
            <p className="text-sm text-white/80">Your AI Business Operations Manager.</p>
          </div>
        </footer>
      </div>
    </ThemeProvider>
  );
}

function Heading({ title, children, light = false, soon = false }: { title: string; children: ReactNode; light?: boolean; soon?: boolean }) {
  return (
    <header className="reveal mb-12 grid gap-x-14 gap-y-5 lg:mb-16 lg:grid-cols-[1.5fr_1fr] lg:items-end">
      <h2 className="landing-h text-[clamp(2.1rem,5vw,3.75rem)]">{title}</h2>
      <div className={`max-w-[48ch] text-lg ${light ? "text-white/80" : "text-muted"}`}>
        {soon && <p className="mb-2"><Chip tone="brand">Coming next</Chip></p>}
        <p>{children}</p>
      </div>
    </header>
  );
}

function Hero({ signIn, ready, reason }: { signIn: string; ready: boolean; reason: string | null }) {
  return (
    <section>
      <div className="relative bg-till pt-28 pb-56 text-on-till sm:pt-32 lg:pt-36">
        <Guilloche className="inset-y-0" />
        <div className="hero-words landing-grid relative grid gap-x-12 gap-y-8 lg:grid-cols-[1.9fr_1fr] lg:items-end">
          <h1 className="landing-h text-[clamp(2.75rem,7.6vw,4.5rem)] lg:text-[clamp(3.5rem,5.8vw,5.4rem)]">
            {["Your AI Business", "Operations", "Manager."].map((line, index) => (
              <span key={line} className="line-print" style={{ "--i": index } as CSSProperties}><span>{line}{" "}</span></span>
            ))}
          </h1>
          <div className="rise lg:pb-3" style={{ "--i": 7 } as CSSProperties}>
            <p className="max-w-[44ch] text-lg text-white/90">
              Sales, stock, money and paperwork in one place. Meet the AI operations manager that understands your business and helps you stay in control.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <GoogleButton href={signIn} className="w-full sm:w-auto" />
              <a href="#start" className="landing-link py-2.5! focus-visible:outline-white">How it works</a>
            </div>
            <SignInNotice ready={ready} reason={reason} />
          </div>
        </div>
      </div>
      <div className="landing-grid relative -mt-40">
        <div aria-hidden className="relative z-10 mx-auto -mb-1.5 h-3.5 max-w-[62rem] rounded-full bg-till-slot shadow-[inset_0_2px_3px_rgb(0_0_0/0.45)]" />
        <HeroScene day={day} stock={stock} />
      </div>
    </section>
  );
}

function Copies() {
  const copies = [
    { title: "Sales", tint: "bg-raised", big: day.sale.total, lines: [day.sale.item, `${day.sale.paid} paid now`, `${day.sale.profit} gross profit`] },
    { title: "Stock", tint: "bg-warn-soft", big: "11 to 9 bags", lines: ["Rice 50kg", "Under its reorder level", "On the restock list"] },
    { title: "Customers", tint: "bg-brand-soft", big: day.sale.credit, lines: [`${day.sale.customer} now owes`, `From ${day.sale.number.toLowerCase()}`, "Clears when a payment is recorded"] },
    { title: "Expenses", tint: "bg-slip", big: day.fuel, lines: ["Generator fuel", "Approved by the owner", "Taken off today's profit"] },
    { title: "Suppliers", tint: "bg-sunken", big: "Purchases", soon: true, lines: ["Who you buy from", "What they charged last time", "What is on its way"] },
  ];
  return (
    <SampleFrame module="sale, copied into each book" showcase className="text-muted">
      <ol className="copies text-ink lg:pb-24">
        {copies.map((copy, index) => (
          <li key={copy.title} className="copy" style={{ "--n": index, zIndex: `var(--z, ${index})` } as CSSProperties}>
            <article className={`h-full border border-line p-6 pb-8 sm:min-h-52 shadow-card lg:min-h-80 lg:pl-9 ${copy.tint} ${index === 0 ? "lg:pl-6" : ""}`}>
              <h3 className="flex flex-wrap items-center gap-2 font-semibold">{copy.title}{copy.soon && <Chip tone="brand">Coming next</Chip>}</h3>
              <p className="figures mt-4 text-2xl whitespace-nowrap lg:mt-14 lg:text-[1.375rem] xl:text-2xl">{copy.big}</p>
              <ul className="mt-3 space-y-1 text-muted">{copy.lines.map((line) => <li key={line}>{line}</li>)}</ul>
            </article>
          </li>
        ))}
      </ol>
    </SampleFrame>
  );
}

function Start() {
  const steps = [
    { title: "Sign in with Google", text: "No new password. We receive your name and email address, nothing else." },
    { title: "Name your business", text: "Say what you sell and where, and choose how large an expense needs your approval." },
    { title: "Record the first sale", text: "Add a product, sell it, and the overview starts adding up from there." },
  ];
  return (
    <section id="start" className="overflow-clip border-t border-line bg-sunken py-24 lg:py-32">
      <div className="landing-grid">
        <Heading title="Running before your next customer.">Three steps, about as long as it takes to count the float.</Heading>
      </div>
      <div className="tape-run mr-5 border-y pl-5 sm:pl-10 lg:pl-[max(2.5rem,calc(50%-39rem))] border-line bg-surface shadow-card sm:mr-10 lg:mr-[max(2.5rem,calc(50%-39rem))]">
        <ol className="grid pr-5 md:grid-cols-3 md:pr-0">
          {steps.map((step, index) => (
            <li key={step.title} className="border-line-strong/60 py-8 not-first:border-t-2 not-first:border-dashed md:px-8 md:py-10 md:not-first:border-t-0 md:not-first:border-l-2 md:first:pl-0">
              <p aria-hidden className="landing-h text-6xl text-brand">{index + 1}</p>
              <h3 className="display mt-5 text-xl">{step.title}</h3>
              <p className="mt-1.5 max-w-[36ch] text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Closing({ signIn }: { signIn: string }) {
  const shared = [["Your name", "Yes"], ["Your email address", "Yes"], ["Your Gmail messages", "Never"], ["Your Drive or contacts", "Never"]];
  return (
    <section id="sign-in" className="relative bg-till py-24 text-on-till lg:py-36">
      <Guilloche className="inset-y-0" />
      <div className="landing-grid relative grid gap-14 lg:grid-cols-[1.35fr_1fr] lg:items-center">
        <div>
          <h2 className="landing-h text-[clamp(2.75rem,8vw,6.25rem)]">Open your till.</h2>
          <p className="mt-6 max-w-[42ch] text-lg text-white/90">Start with today&rsquo;s first sale. Your records stay in your own workspace, visible only to the people in it.</p>
          <GoogleButton href={signIn} className="mt-8 w-full sm:w-auto" />
        </div>
        <div className="mx-auto w-full max-w-md">
          <div aria-hidden className="relative z-10 h-3.5 rounded-full bg-till-slot shadow-[inset_0_2px_3px_rgb(0_0_0/0.45)]" />
          <div className="-mt-1.5 overflow-hidden px-4">
            <div className="closing-slip torn bg-paper px-6 pt-8 pb-10 text-paper-ink">
              <p className="flex items-center justify-between font-semibold">What Google shares with us <Mark className="size-5 text-till" /></p>
              <dl className="mt-5 space-y-2.5">
                {shared.map(([label, answer]) => <div key={label} className="flex items-baseline"><dt>{label}</dt><span aria-hidden className="leader" /><dd className="font-semibold"><Icon name={answer === "Yes" ? "check" : "close"} className="mr-1 inline size-4 align-[-0.15em]" />{answer}</dd></div>)}
              </dl>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
