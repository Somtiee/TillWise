"use client";

import Link from "next/link";
import { useState } from "react";
import { OpenEntry } from "@/components/entry/open-entry";
import { initials } from "@/components/shell/workspace-switcher";
import { FilterBar } from "@/components/ui/filter-bar";
import { Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  balance: Money;
}

const Person = ({ customer }: { customer: Customer }) => (
  <span className="flex min-w-0 items-center gap-3">
    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand">{initials(customer.name)}</span>
    <span className="min-w-0">
      <Link href={`/transactions?q=${encodeURIComponent(customer.name)}`} className="block truncate py-0.5 font-medium hover:text-brand hover:underline">{customer.name}</Link>
      {customer.phone && <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`} className="block truncate py-0.5 text-sm text-muted hover:text-brand">{customer.phone}</a>}
    </span>
  </span>
);

const Pay = ({ customer }: { customer: Customer }) => (
  <OpenEntry entry={{ kind: "payment", customer: { id: customer.id, name: customer.name, owes: customer.balance.display } }} size="sm">Record payment</OpenEntry>
);

const Balance = ({ customer }: { customer: Customer }) =>
  customer.balance.minor > 0 ? <span className="figures">{customer.balance.display}</span>
  : customer.balance.minor < 0 ? <span className="text-muted">In credit {customer.balance.display.replace("-", "")}</span>
  : <span className="text-muted">Settled</span>;

export function CustomerList({ customers, search, owingOnly }: { customers: Customer[]; search: string; owingOnly: boolean }) {
  const [text, setText] = useState(search);
  const [show, setShow] = useState(owingOnly ? "owing" : "all");
  const term = text.trim().toLowerCase();
  const owing = customers.filter((customer) => customer.balance.minor > 0);
  const shown = (show === "owing" ? [...owing].sort((a, b) => b.balance.minor - a.balance.minor) : customers).filter((customer) => `${customer.name} ${customer.phone ?? ""}`.toLowerCase().includes(term));

  if (customers.length === 0) {
    return (
      <Empty icon="customers" title="No customers yet" action={<OpenEntry entry={{ kind: "customer" }} variant="primary">Add the first customer</OpenEntry>}>
        Add anyone who buys on credit, so you always know what is owed.
      </Empty>
    );
  }
  return (
    <>
      <FilterBar label="Find a customer" text={text} onText={setText} value={show} onValue={setShow} options={[{ value: "all", label: `All ${customers.length}` }, { value: "owing", label: `Owing ${owing.length}` }]} />
      {shown.length === 0 ? (
        <Empty icon="search" title={term ? `No customer matches “${text.trim()}”` : "Nobody owes you money"} />
      ) : (
        <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
          <DataTable
            label="Customers"
            rows={shown}
            columns={[
              { header: "Customer", cell: (row) => <Person customer={row} /> },
              { header: "Owes", align: "right", cell: (row) => <Balance customer={row} /> },
              { header: "Action", align: "right", cell: (row) => row.balance.minor > 0 && <Pay customer={row} /> },
            ]}
            mobile={(row) => (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3"><Person customer={row} /><span className="shrink-0"><Balance customer={row} /></span></div>
                {row.balance.minor > 0 && <Pay customer={row} />}
              </div>
            )}
          />
        </section>
      )}
    </>
  );
}
