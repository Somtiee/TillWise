import type { Metadata } from "next";
import { AiSwitch } from "@/components/ai-switch";
import { currentTerms, permissionOf } from "@/agent/terms";
import { dailyLimit, type ProviderStatus, providerStatus, STATE_LABELS } from "@/agent/provider";
import { BusinessCard, type BusinessDetails } from "@/components/business-details";
import { businessDetails } from "@/modules/profile";
import { storageStatus } from "@/storage";
import { Page } from "@/components/shell/page";
import { ThemeControl } from "@/components/shell/theme";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/states";
import { type CategoryRow, CategoryList, type TaxRow, TaxList } from "@/components/settings-lists";
import { hasRole } from "@/core/context";
import { money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listExpenseCategories } from "@/modules/expenses";
import { listProductCategories } from "@/modules/inventory";
import { listTaxRates } from "@/modules/taxes";
import { type ConnectorStatus, connectorStatus } from "@/integrations/gateway";
import { deepgramStatus } from "@/integrations/deepgram";
import { pineconeStatus } from "@/integrations/pinecone";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Settings" };

/** Update a line here only after a real call to the real service has succeeded (see docs/ROADMAP.md). */
const CONNECTIONS = [
  { name: "WorkOS", use: "Google sign-in", works: true },
];

const LINKED: Record<ConnectorStatus["state"], string> = { connected: "Connected", restricted: "Access restricted", available: "Not connected", not_offered: "Not offered", unreachable: "Can’t be checked" };

/** What the owner of this server does to connect each kind of model. */
const STEPS: Record<ProviderStatus["provider"], { steps: string[]; cost: string }> = {
  gemini: {
    steps: [
      "Create a free key in Google AI Studio. Leave billing switched off.",
      "Paste the key on the Fly.io page below, never into TILLWISE, and allow only this server to use it.",
      "Set COPILOT_PROVIDER=gemini on the server and restart it. Nothing is sent to Google before that.",
    ],
    cost: "On the free plan questions cost nothing, and Google limits how many there are.",
  },
  claude: {
    steps: [
      "You need a Claude organisation that pays Anthropic for the API. A Claude chat subscription is not enough.",
      "Link it to this server from Fly.io. Claude’s own page then asks an admin to approve it. Set a monthly spending limit there.",
      "Set COPILOT_PROVIDER=claude on the server and restart it. Nothing is sent to Claude before that.",
    ],
    cost: "After that every question costs money.",
  },
  compatible: { steps: ["Follow docs/COPILOT.md to connect a service of your own."], cost: "It may cost money." },
};

/** The model behind the copilot, as the connector gateway reports it now. */
function ModelRow({ status, isOwner }: { status: ProviderStatus; isOwner: boolean }) {
  const connected = status.state === "connected";
  const fine = connected && status.live;
  return (
    <li className="py-3 first:pt-0">
      <div className="flex items-center justify-between gap-4">
        <span><span className="block font-medium">{status.name}</span><span className="block text-sm text-muted">Writes the operations manager&rsquo;s answers where it is allowed</span></span>
        <Chip tone={fine ? "ok" : "warn"} icon={fine ? "check" : undefined}>{connected && !status.live ? "Connected, not switched on" : STATE_LABELS[status.state]}</Chip>
      </div>
      <p className="mt-2 text-sm text-pretty text-muted">{status.detail}{!status.live && " Meanwhile the operations manager works in test mode, from your records and without AI."}</p>
      {isOwner && !status.live && (
        <div className="mt-3 rounded-control bg-sunken px-3.5 py-3 text-sm">
          <p className="font-semibold">To switch it on</p>
          <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-pretty marker:text-muted">{STEPS[status.provider].steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className="mt-2 text-pretty text-muted">{STEPS[status.provider].cost} TILLWISE stops at {dailyLimit()} questions a day.</p>
          {status.setupUrl && <ButtonLink href={status.setupUrl} target="_blank" rel="noreferrer" size="sm" className="mt-3">Open the Fly.io page</ButtonLink>}
        </div>
      )}
    </li>
  );
}

export default async function SettingsPage() {
  const ctx = await pageCtx();
  const { business, role } = ctx;
  const [details, taxes, expenseCategories, productCategories, model, box, pinecone, deepgram] = await Promise.all([
    runQuery(ctx, businessDetails, {}) as unknown as Promise<BusinessDetails>,
    runQuery(ctx, listTaxRates, {}) as unknown as Promise<TaxRow[]>,
    runQuery(ctx, listExpenseCategories, { includeHidden: true }) as unknown as Promise<CategoryRow[]>,
    runQuery(ctx, listProductCategories, {}) as unknown as Promise<CategoryRow[]>,
    providerStatus(),
    connectorStatus(["box"], "Box"),
    pineconeStatus(),
    deepgramStatus(),
  ]);
  const terms = currentTerms();
  const permission = permissionOf(business);
  const storage = storageStatus();
  const facts = [
    { label: "Currency", value: business.currency },
    { label: "Time zone", value: business.timezone.replace("_", " ") },
    { label: "Spending above this needs the owner", value: money(business.expenseApprovalMinor, business.currency).display },
    { label: "Uploaded files are kept", value: storage.ready ? (storage.durable ? "In Box" : "On this server's disk") : "Nowhere yet" },
    { label: "Your role", value: role[0]!.toUpperCase() + role.slice(1) },
  ];
  return (
    <Page>
      <PageHeader title="Settings" />
      <div className="gap-4 *:mb-4 *:break-inside-avoid @3xl:columns-2">
        <Card title="Appearance" order={1}>
          <p className="mb-3 text-muted">Choose a theme, or follow your device. TILLWISE also follows your device&rsquo;s reduced motion setting.</p>
          <ThemeControl className="w-full sm:w-80" />
        </Card>
        <Card title="On your papers" order={2}><BusinessCard details={details} /></Card>
        <Card title="Business" order={2}>
          <dl className="divide-y divide-line">
            {facts.map((fact) => (
              <div key={fact.label} className="flex justify-between gap-6 py-2.5 first:pt-0 last:pb-0">
                <dt className="text-muted">{fact.label}</dt>
                <dd className="text-right font-medium">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Team" order={2} action={<ButtonLink href="/settings/team" size="sm">Open</ButtonLink>}><p className="text-pretty text-muted">Who works in this business, and what each may do.</p></Card>
        <Card title="Scheduled checks" order={2} action={<ButtonLink href="/settings/checks" size="sm">Open</ButtonLink>}><p className="text-pretty text-muted">What TILLWISE looks over for you every day, and what it found.</p></Card>
        <Card title="Taxes on sales" order={3}><TaxList taxes={taxes} /></Card>
        {hasRole(role, "manager") && <Card title="Product categories" order={4}><CategoryList kind="product" rows={productCategories} /></Card>}
        {hasRole(role, "manager") && <Card title="Expense categories" order={5}><CategoryList kind="expense" rows={expenseCategories} /></Card>}
        {terms && model.live && (
          <Card title={<span id="ai" className="scroll-mt-24">AI answers for {business.name}</span>} order={6}>
            <AiSwitch name={model.name} terms={terms} on={permission === "yes"} blocked={permission === "country"} isOwner={role === "owner"} isDemo={business.isDemo} />
          </Card>
        )}
        <Card title={<span id="connections" className="scroll-mt-24">Connections</span>} order={6}>
          <ul className="divide-y divide-line">
            <ModelRow status={model} isOwner={role === "owner"} />
            {[{ name: "Box", use: "Keeps the original files", status: box }, { name: "Pinecone", use: "Finds things by meaning in your documents", status: pinecone }, { name: "Deepgram", use: "Turns speech into text and reads the briefing aloud", status: deepgram }].map(({ name, use, status }) => (
              <li key={name} className="flex items-center justify-between gap-4 py-3">
                <span><span className="block font-medium">{name}</span><span className="block text-sm text-muted">{use}</span></span>
                <Chip tone={status.state === "connected" ? "ok" : "warn"} icon={status.state === "connected" ? "check" : undefined}>{LINKED[status.state]}</Chip>
              </li>
            ))}
            {hasRole(role, "manager") && <li className="py-3"><ButtonLink href="/settings/connections" size="sm">Details and permissions</ButtonLink></li>}
            {CONNECTIONS.map((item) => (
              <li key={item.name} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <span><span className="block font-medium">{item.name}</span><span className="block text-sm text-muted">{item.use}</span></span>
                {item.works ? <Chip tone="ok" icon="check">Working</Chip> : <Chip>Not confirmed yet</Chip>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
