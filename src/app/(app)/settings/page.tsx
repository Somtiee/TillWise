import type { Metadata } from "next";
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
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Settings" };

/** Update a line here only after a real call to the real service has succeeded (see docs/ROADMAP.md). */
const CONNECTIONS = [
  { name: "WorkOS", use: "Google sign-in", works: true },
  { name: "Box", use: "Stores documents" },
  { name: "Pinecone", use: "Finds things by meaning in your documents" },
  { name: "Deepgram", use: "Turns speech into text" },
];

/** The model behind the copilot, as the connector gateway reports it now. */
function ModelRow({ status, isOwner }: { status: ProviderStatus; isOwner: boolean }) {
  const connected = status.state === "connected";
  const fine = connected && status.live;
  return (
    <li className="py-3 first:pt-0">
      <div className="flex items-center justify-between gap-4">
        <span><span className="block font-medium">{status.name}</span><span className="block text-sm text-muted">Writes the operations manager&rsquo;s answers</span></span>
        <Chip tone={fine ? "ok" : "warn"} icon={fine ? "check" : undefined}>{connected && !status.live ? "Connected, switched off" : STATE_LABELS[status.state]}</Chip>
      </div>
      <p className="mt-2 text-sm text-pretty text-muted">{status.detail}{!status.live && " Meanwhile the operations manager works in test mode, from your records and without AI."}</p>
      {isOwner && !status.live && (
        <div className="mt-3 rounded-control bg-sunken px-3.5 py-3 text-sm">
          <p className="font-semibold">To switch it on</p>
          <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-pretty marker:text-muted">
            <li>You need a Claude organisation that pays Anthropic for the API. A Claude chat subscription is not enough.</li>
            <li>Link it to this server from Fly.io. Claude&rsquo;s own page then asks an admin to approve it. Set a monthly spending limit there.</li>
            <li>Set <code className="font-semibold">COPILOT_PROVIDER=claude</code> on the server and restart it. TILLWISE asks no questions of the model before that.</li>
          </ol>
          <p className="mt-2 text-pretty text-muted">After that every question costs money. TILLWISE stops at {dailyLimit()} questions a day.</p>
          {status.setupUrl && <ButtonLink href={status.setupUrl} target="_blank" rel="noreferrer" size="sm" className="mt-3">Open the Fly.io page</ButtonLink>}
        </div>
      )}
    </li>
  );
}

export default async function SettingsPage() {
  const ctx = await pageCtx();
  const { business, role } = ctx;
  const [details, taxes, expenseCategories, productCategories, model] = await Promise.all([
    runQuery(ctx, businessDetails, {}) as unknown as Promise<BusinessDetails>,
    runQuery(ctx, listTaxRates, {}) as unknown as Promise<TaxRow[]>,
    runQuery(ctx, listExpenseCategories, { includeHidden: true }) as unknown as Promise<CategoryRow[]>,
    runQuery(ctx, listProductCategories, {}) as unknown as Promise<CategoryRow[]>,
    providerStatus(),
  ]);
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
        <Card title="Taxes on sales" order={3}><TaxList taxes={taxes} /></Card>
        {hasRole(role, "manager") && <Card title="Product categories" order={4}><CategoryList kind="product" rows={productCategories} /></Card>}
        {hasRole(role, "manager") && <Card title="Expense categories" order={5}><CategoryList kind="expense" rows={expenseCategories} /></Card>}
        <Card title={<span id="connections" className="scroll-mt-24">Connections</span>} order={6}>
          <ul className="divide-y divide-line">
            <ModelRow status={model} isOwner={role === "owner"} />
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
