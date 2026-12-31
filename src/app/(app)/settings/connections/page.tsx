import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BoxTools, IndexWaiting, SearchSwitch } from "@/components/connections";
import { When } from "@/components/documents/parts";
import { Watching } from "@/components/documents/watching";
import { Notice } from "@/components/entry/parts";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Back, Facts } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import { hasRole } from "@/core/context";
import { runQuery } from "@/core/operations";
import { mayIndex, SEARCH_TERMS } from "@/documents/search-terms";
import { type ConnectorStatus, connectorStatus } from "@/integrations/gateway";
import { pineconeStatus } from "@/integrations/pinecone";
import { deepgramStatus } from "@/integrations/deepgram";
import { voicePermission } from "@/agent/voice";
import { VoiceSwitch } from "@/components/voice/voice-switch";
import { connectionHistory } from "@/modules/connections";
import { documentSearchStatus } from "@/modules/document-index";
import { storageStatus } from "@/storage";
import { businessReference } from "@/storage/box";
import { pageCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Connections" };

interface Activity { provider: string; operation: string; succeeded: number; lastOkAt: Date | null; lastError: string | null; lastErrorAt: Date | null }

const STATE: Record<ConnectorStatus["state"], { label: string; tone: "ok" | "warn" | "danger" | "neutral" }> = {
  connected: { label: "Connected", tone: "ok" },
  restricted: { label: "Access restricted", tone: "danger" },
  available: { label: "Not connected", tone: "warn" },
  not_offered: { label: "Not offered", tone: "neutral" },
  unreachable: { label: "Can’t be checked", tone: "warn" },
};
/** The access each connection asks for, in plain words. */
const SCOPES: Record<string, string> = { root_readwrite: "Read and write everything in the Box account" };

/** The newest success, and the newest failure only while nothing has worked since. */
function recordOf(activity: Activity[], provider: string) {
  const rows = activity.filter((row) => row.provider === provider);
  const at = (operation?: string) => rows.filter((row) => !operation || row.operation === operation).map((row) => row.lastOkAt).filter((time) => time !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const failed = rows.filter((row) => row.lastErrorAt && (!row.lastOkAt || row.lastErrorAt > row.lastOkAt)).sort((a, b) => b.lastErrorAt!.getTime() - a.lastErrorAt!.getTime())[0];
  return { at, failed, times: (operation: string) => rows.find((row) => row.operation === operation)?.succeeded ?? 0 };
}
const moment = (time: Date | null) => (time ? <When at={time} /> : <span className="font-normal text-muted">Never</span>);

function Setup({ status, steps, children }: { status: ConnectorStatus; steps: ReactNode[]; children?: ReactNode }) {
  return (
    <div className="rounded-control bg-sunken px-3.5 py-3 text-sm">
      <p className="font-semibold">To connect it</p>
      <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-pretty marker:text-muted">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
      {children}
      {status.setupUrl && <ButtonLink href={status.setupUrl} target="_blank" rel="noreferrer" size="sm" className="mt-3">Open the Fly.io page</ButtonLink>}
    </div>
  );
}

export default async function ConnectionsPage() {
  const ctx = await pageCtx();
  const isOwner = ctx.role === "owner";
  const [box, pinecone, deepgram, history, search] = await Promise.all([
    connectorStatus(["box"], "Box"),
    pineconeStatus(),
    deepgramStatus(),
    hasRole(ctx.role, "manager") ? (runQuery(ctx, connectionHistory, {}) as Promise<{ activity: Activity[]; files: { inBox: number; elsewhere: number } }>) : null,
    runQuery(ctx, documentSearchStatus, {}) as Promise<{ on: boolean; allowed: boolean; counts: { indexed: number; waiting: number; processing: number; failed: number } }>,
  ]);
  if (!history) {
    return <Page><Back href="/settings">Settings</Back><PageHeader title="Connections" /><Card><p className="text-muted">Only managers and the owner can see this page.</p></Card></Page>;
  }
  const storage = storageStatus();
  const inUse = storage.name === "box";
  const [boxed, found] = [recordOf(history.activity, "box"), recordOf(history.activity, "pinecone")];
  const { counts } = search;
  const total = counts.indexed + counts.waiting + counts.processing + counts.failed;
  const allowed = mayIndex(ctx.business);
  return (
    <Page>
      <Watching on={search.on && counts.processing > 0} />
      <Back href="/settings">Settings</Back>
      <PageHeader title="Connections" note="Where your documents are kept, and what makes them searchable." />
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <Card title="Box" order={1} action={<Chip tone={STATE[box.state].tone} icon={box.state === "connected" ? "check" : undefined}>{STATE[box.state].label}</Chip>}>
          <div className="space-y-4">
            <p className="text-pretty text-muted">Keeps the original files. TILLWISE keeps what each one is, who it is from and which record it belongs to.</p>
            {box.state !== "connected" && <p className="text-sm text-pretty text-muted">{box.detail}</p>}
            {boxed.failed && <Notice>The last problem was on <When at={boxed.failed.lastErrorAt!} />: {boxed.failed.lastError}.</Notice>}
            <Facts
              rows={[
                { label: "New files go to", value: inUse ? "Box" : storage.ready ? "This server’s disk" : "Nowhere yet" },
                { label: "Files in Box", value: `${history.files.inBox}${history.files.elsewhere ? `, and ${history.files.elsewhere} elsewhere` : ""}` },
                { label: "Your folder", value: `TILLWISE / Businesses / ${businessReference(ctx.business.id)}` },
                { label: "Permission", value: box.state === "connected" ? box.scopes.map((scope) => SCOPES[scope] ?? scope).join(", ") || "Not stated" : "None" },
                { label: "Last success", value: moment(boxed.at()) },
                { label: "Last upload", value: moment(boxed.at("upload")) },
                { label: "Last file opened", value: moment(boxed.at("download")) },
              ]}
            />
            {box.state === "connected" && <BoxTools elsewhere={history.files.elsewhere} canMove={isOwner && inUse} />}
            {box.state === "connected" && !inUse && <p className="text-sm text-pretty text-muted">Box is connected, but new files still go to this server&rsquo;s disk until STORAGE_PROVIDER is set to box on the server.</p>}
            {isOwner && box.state === "available" && (
              <Setup status={box} steps={["Make a free Box account just for TILLWISE. Do not use one with private files in it.", "Open the Fly.io page below and sign in to that Box account.", "Allow only this server to use the connection, and save."]}>
                <p className="mt-2 text-pretty text-warn">Box gives this connection permission to read and write everything in the account. It can&rsquo;t be limited to one folder.</p>
              </Setup>
            )}
            {isOwner && box.manageUrl && box.state !== "available" && <ButtonLink href={box.manageUrl} target="_blank" rel="noreferrer" size="sm">Manage it on Fly.io</ButtonLink>}
          </div>
        </Card>
        <Card title="Pinecone" order={2} action={<Chip tone={search.on ? "ok" : STATE[pinecone.state].tone === "ok" ? "neutral" : STATE[pinecone.state].tone} icon={search.on ? "check" : undefined}>{pinecone.state === "connected" ? (search.on ? "Connected" : "Connected, off for this business") : STATE[pinecone.state].label}</Chip>}>
          <div className="space-y-4">
            <p className="text-pretty text-muted">Finds documents by what they mean, not only by their words. Names, numbers and exact words are always searched, with or without it.</p>
            {pinecone.state !== "connected" && <p className="text-sm text-pretty text-muted">{pinecone.detail}</p>}
            {found.failed && <Notice>The last problem was on <When at={found.failed.lastErrorAt!} />: {found.failed.lastError}.</Notice>}
            <Facts
              rows={[
                { label: "Documents indexed", value: `${counts.indexed} of ${total}` },
                counts.processing > 0 && { label: "Being indexed", value: String(counts.processing) },
                counts.failed > 0 && { label: "Failed", value: <span className="text-danger">{counts.failed}</span> },
                { label: "Last indexed", value: moment(found.at("index")) },
                { label: "Last search", value: moment(found.at("search")) },
              ]}
            />
            {search.on && counts.waiting + counts.failed > 0 && <IndexWaiting waiting={counts.waiting + counts.failed} />}
            {isOwner && pinecone.state === "connected" && <div className="border-t border-line pt-4"><SearchSwitch on={allowed} terms={SEARCH_TERMS} isDemo={ctx.business.isDemo} leftovers={allowed ? 0 : counts.indexed} /></div>}
            {isOwner && pinecone.state === "available" && (
              <Setup status={pinecone} steps={["Make a free Pinecone account on the Starter plan. It needs no card.", "Create an API key there.", "Paste the key on the Fly.io page below, never into TILLWISE, allow only this server to use it, and save."]}>
                <p className="mt-2 text-pretty text-muted">The free plan stops when its monthly allowance is used up. Search by words goes on working.</p>
              </Setup>
            )}
            {isOwner && pinecone.manageUrl && pinecone.state !== "available" && <ButtonLink href={pinecone.manageUrl} target="_blank" rel="noreferrer" size="sm">Manage it on Fly.io</ButtonLink>}
          </div>
        </Card>
      </div>
      <div className="grid items-start gap-4 pt-4 @3xl:grid-cols-2">
        <Card title="Deepgram" order={3} action={<Chip tone={deepgram.state === "connected" ? (voicePermission(ctx.business) === "yes" ? "ok" : "neutral") : STATE[deepgram.state].tone} icon={deepgram.state === "connected" && voicePermission(ctx.business) === "yes" ? "check" : undefined}>{deepgram.state === "connected" ? (voicePermission(ctx.business) === "yes" ? "Connected" : "Connected, voice is off for this business") : STATE[deepgram.state].label}</Chip>}>
          <div className="space-y-4">
            <p className="text-pretty text-muted">Turns speech into text, and reads the daily briefing aloud.</p>
            {deepgram.state !== "connected" && <p className="text-sm text-pretty text-muted">{deepgram.detail}</p>}
            {deepgram.state === "connected" && <VoiceSwitch on={voicePermission(ctx.business) === "yes"} isOwner={isOwner} isDemo={ctx.business.isDemo} />}
            {isOwner && deepgram.state === "available" && (
              <Setup status={deepgram} steps={["Make a free Deepgram account. It needs no card and includes starter credit.", "Create an API key for TILLWISE there.", "Paste the key on the Fly.io page below, allow only this server to use it, and save."]} />
            )}
            {isOwner && deepgram.manageUrl && deepgram.state !== "available" && <ButtonLink href={deepgram.manageUrl} target="_blank" rel="noreferrer" size="sm">Manage it on Fly.io</ButtonLink>}
          </div>
        </Card>
      </div>
    </Page>
  );
}
