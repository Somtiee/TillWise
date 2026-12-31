import type { Metadata } from "next";
import Link from "next/link";
import { ChecksSwitch, RunChecks } from "@/components/checks";
import { When } from "@/components/documents/parts";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import { runQuery } from "@/core/operations";
import type { Finding } from "@/modules/background";
import { backgroundWork } from "@/modules/background";
import { pageCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Scheduled checks" };

interface Run { id: string; task: string; period: string; status: "running" | "done" | "failed"; attempts: number; startedBy: "schedule" | "person"; startedAt: Date; finishedAt: Date | null; result: Finding | null; error: string | null }
interface Work { on: boolean; tasks: { name: string; label: string; about: string; monthly: boolean }[]; runs: Run[] }

const STATE = { running: { label: "Running", tone: "neutral" }, done: { label: "Done", tone: "ok" }, failed: { label: "Failed", tone: "danger" } } as const;

export default async function ChecksPage() {
  const ctx = await pageCtx();
  const isOwner = ctx.role === "owner";
  const { on, tasks, runs } = (await runQuery(ctx, backgroundWork, { limit: 60 })) as Work;
  const labels = new Map(tasks.map((task) => [task.name, task.label]));
  return (
    <Page>
      <Back href="/settings">Settings</Back>
      <PageHeader title="Scheduled checks" note="TILLWISE looks over the records every morning and again in the evening. It changes none of them, and it messages nobody.">
        {isOwner && on && <RunChecks />}
      </PageHeader>
      {isOwner && <div className="mb-4"><ChecksSwitch on={on} /></div>}
      <div className="grid gap-4 @3xl:grid-cols-2">
        {tasks.map((task, index) => {
          const last = runs.find((run) => run.task === task.name);
          return (
            <Card key={task.name} title={task.label} order={index + 1} action={last ? <Chip tone={STATE[last.status].tone} icon={last.status === "done" ? "check" : undefined}>{STATE[last.status].label}</Chip> : <Chip>Not run yet</Chip>}>
              {last?.status === "done" && last.result ? (
                <>
                  <p className="text-pretty"><Link href={last.result.href} className="font-medium hover:text-brand hover:underline">{last.result.headline}</Link></p>
                  {last.result.lines && last.result.lines.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm marker:text-muted">{last.result.lines.map((line, at) => <li key={at}>{line}</li>)}</ul>}
                </>
              ) : last?.status === "failed" ? <p className="text-pretty text-danger">{last.error}.</p> : <p className="text-pretty text-muted">{task.about}</p>}
              {last && <p className="mt-3 text-sm text-muted"><When at={last.finishedAt ?? last.startedAt} />, {last.startedBy === "schedule" ? "on schedule" : "when you asked"}{last.attempts > 1 && `, try ${last.attempts}`}</p>}
            </Card>
          );
        })}
      </div>
      {runs.length > tasks.length && (
        <Card title="Earlier" className="mt-4" flush>
          <ul className="divide-y divide-line">
            {runs.filter((run) => runs.find((other) => other.task === run.task) !== run).map((run) => (
              <li key={run.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 sm:px-5">
                <span className="w-44 shrink-0 font-medium">{labels.get(run.task)}</span>
                <span className="min-w-0 flex-1 basis-64 text-sm text-pretty text-muted">{run.status === "done" ? run.result?.headline : run.error}</span>
                <span className="text-sm text-muted"><When at={run.startedAt} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
