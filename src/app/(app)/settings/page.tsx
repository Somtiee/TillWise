import type { Metadata } from "next";
import { BusinessCard, type BusinessDetails } from "@/components/business-details";
import { businessDetails } from "@/modules/profile";
import { storageStatus } from "@/storage";
import { Page } from "@/components/shell/page";
import { ThemeControl } from "@/components/shell/theme";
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
  { name: "Claude", use: "Answers questions and drafts entries" },
  { name: "WorkOS", use: "Google sign-in", works: true },
  { name: "Box", use: "Stores documents" },
  { name: "Pinecone", use: "Finds things by meaning in your documents" },
  { name: "Deepgram", use: "Turns speech into text" },
];

export default async function SettingsPage() {
  const ctx = await pageCtx();
  const { business, role } = ctx;
  const [details, taxes, expenseCategories, productCategories] = await Promise.all([
    runQuery(ctx, businessDetails, {}) as unknown as Promise<BusinessDetails>,
    runQuery(ctx, listTaxRates, {}) as unknown as Promise<TaxRow[]>,
    runQuery(ctx, listExpenseCategories, { includeHidden: true }) as unknown as Promise<CategoryRow[]>,
    runQuery(ctx, listProductCategories, {}) as unknown as Promise<CategoryRow[]>,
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
        <Card title="Connections" order={6}>
          <ul className="divide-y divide-line">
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
