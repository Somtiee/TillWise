import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { ThemeControl } from "@/components/shell/theme";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/states";
import { money } from "@/core/money";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Settings" };

/** Update a line here only after a real call to the real service has succeeded (see docs/ROADMAP.md). */
const CONNECTIONS = [
  { name: "Claude", use: "Answers questions and drafts entries" },
  { name: "WorkOS", use: "Sign-in, team members and roles" },
  { name: "Box", use: "Stores documents" },
  { name: "Pinecone", use: "Finds things by meaning in your documents" },
  { name: "Deepgram", use: "Turns speech into text" },
];

export default async function SettingsPage() {
  const { business, role } = await pageCtx();
  const facts = [
    { label: "Business name", value: business.name },
    { label: "Currency", value: business.currency },
    { label: "Time zone", value: business.timezone.replace("_", " ") },
    { label: "Expenses above this need the owner", value: money(business.expenseApprovalMinor, business.currency).display },
    { label: "Your role", value: role[0]!.toUpperCase() + role.slice(1) },
  ];
  return (
    <Page>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <Card title="Appearance" order={1}>
          <p className="mb-3 text-muted">Choose a theme, or follow your device. TILLWISE also follows your device&rsquo;s reduced motion setting.</p>
          <ThemeControl className="w-full sm:w-80" />
        </Card>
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
        <Card title="Connections" order={3} className="@3xl:col-span-2">
          <ul className="divide-y divide-line">
            {CONNECTIONS.map((item) => (
              <li key={item.name} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <span><span className="block font-medium">{item.name}</span><span className="block text-sm text-muted">{item.use}</span></span>
                <Chip>Not confirmed yet</Chip>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
