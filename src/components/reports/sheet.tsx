import type { ReportDoc, ReportStamp } from "@/reports/doc";
import type { ReportOptions } from "@/reports/catalogue";
import { isNumeric, showCell, showFact, showWhen } from "@/reports/format";
import { Mark } from "@/components/brand";

const TONES = { ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", danger: "bg-danger-soft text-danger", neutral: "bg-sunken text-muted" } as const;
const PREVIEW_ROWS = 60;

/** A report on screen, drawn from the same figures as its PDF. Paper stays paper in the dark. */
export function ReportSheet({ doc, stamp, options, logoUrl }: { doc: ReportDoc; stamp: ReportStamp | null; options: Pick<ReportOptions, "dateStyle" | "moneyStyle">; logoUrl: string | null }) {
  const cell = (value: Parameters<typeof showCell>[0], type: Parameters<typeof showCell>[1]) => showCell(value, type, doc.currency, options);
  const when = stamp ? showWhen(doc, stamp, options.dateStyle) : showWhen(doc, { generatedAt: new Date(), timezone: "UTC" }, options.dateStyle);
  const { business } = doc;
  return (
    <article aria-label={doc.title} className="scheme-light @container rounded-card border border-line bg-paper p-5 text-[0.9375rem] text-paper-ink shadow-card sm:p-8">
      <header className="grid items-start gap-x-8 gap-y-4 @lg:grid-cols-2 border-b border-paper-line pb-5">
        <div className="min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logoUrl && <img src={logoUrl} alt="" className="mb-2 max-h-14 max-w-44 object-contain" />}
          <p className="text-lg font-bold">{business.name}</p>
          <div className="text-sm text-paper-muted">
            {business.address && <p className="whitespace-pre-line">{business.address}</p>}
            {(business.phone || business.email) && <p>{[business.phone, business.email].filter(Boolean).join("   ")}</p>}
            {business.taxNumber && <p>Tax number {business.taxNumber}</p>}
          </div>
        </div>
        <div className="min-w-0 @lg:text-right">
          <h2 className="display text-2xl text-brand">{doc.title}</h2>
          {stamp && <p className="font-semibold">{stamp.reference}{stamp.revision > 1 && `, revision ${stamp.revision}`}</p>}
          {when && <p>{when}</p>}
          {doc.status && <p className={`mt-2 inline-block rounded-md px-2 py-0.5 text-sm font-semibold ${TONES[doc.status.tone]}`}>{doc.status.label}</p>}
        </div>
      </header>
      {business.isDemo && <p className="mt-4 rounded-md bg-warn-soft px-3 py-1.5 text-sm font-semibold text-warn">Demo shop. Every name and figure here is invented.</p>}
      {doc.parties.length + doc.facts.length > 0 && (
        <div className="mt-5 grid gap-5 @md:grid-cols-2">
          {doc.parties.map((party) => (
            <div key={party.label}><p className="text-sm text-paper-muted">{party.label}</p><p className="font-bold">{party.name}</p>{party.lines.map((line) => <p key={line} className="text-sm whitespace-pre-line">{line}</p>)}</div>
          ))}
          {doc.facts.length > 0 && (
            <dl className="space-y-1 text-sm">
              {doc.facts.map((fact) => <div key={fact.label} className="flex gap-4"><dt className="w-28 shrink-0 text-paper-muted">{fact.label}</dt><dd className="font-semibold">{showFact(fact, options.dateStyle)}</dd></div>)}
            </dl>
          )}
        </div>
      )}
      {doc.summary.length > 0 && (
        <dl className="mt-6 grid grid-cols-2 gap-2 @2xl:grid-cols-4">
          {doc.summary.map((item) => (
            <div key={item.label} className={`rounded-control px-3 py-3 @lg:px-3.5 ${item.strong ? "bg-brand text-on-brand" : "bg-sunken"}`}><dt className="text-sm opacity-80">{item.label}</dt><dd className="figures mt-0.5 text-base break-words @lg:text-lg">{cell(item.value, item.type)}</dd></div>
          ))}
        </dl>
      )}
      {doc.sections.map((section) => (
        <section key={section.key} className="mt-7">
          <h3 className="font-bold">{section.title}</h3>
          {section.note && <p className="text-sm text-paper-muted">{section.note}</p>}
          {section.rows.length === 0 ? <p className="mt-2 text-paper-muted">{section.empty || "Nothing to show."}</p> : (
            <div className="-mx-5 mt-2 overflow-x-auto px-5 sm:mx-0 sm:px-0">
              <table className="w-full text-sm">
                <thead><tr className="bg-sunken text-paper-muted">{section.columns.map((column) => <th key={column.key} scope="col" className={`px-2 py-2 font-semibold whitespace-nowrap ${isNumeric(column.type) ? "text-right" : "text-left"}`}>{column.label}</th>)}</tr></thead>
                <tbody>
                  {section.rows.slice(0, PREVIEW_ROWS).map((row, index) => (
                    <tr key={index} className="border-b border-paper-line">{section.columns.map((column, at) => <td key={column.key} className={`px-2 py-2 align-top ${isNumeric(column.type) ? "text-right whitespace-nowrap tabular-nums" : column.type === "date" ? "whitespace-nowrap" : "min-w-24"}`}>{cell(row[at], column.type)}</td>)}</tr>
                  ))}
                </tbody>
                {section.totals && <tfoot><tr className="border-t-2 border-paper-ink font-bold">{section.totals.map((value, at) => <td key={at} className={`px-2 py-2 ${isNumeric(section.columns[at]!.type) ? "text-right whitespace-nowrap tabular-nums" : ""}`}>{cell(value, section.columns[at]!.type)}</td>)}</tr></tfoot>}
              </table>
              {section.rows.length > PREVIEW_ROWS && <p className="py-2 text-sm text-paper-muted">The first {PREVIEW_ROWS} of {section.rows.length.toLocaleString("en")} rows. The files hold them all.</p>}
            </div>
          )}
        </section>
      ))}
      {doc.totals.length > 0 && (
        <dl className="mt-5 ml-auto max-w-sm">
          {doc.totals.map((item, index) => <div key={index} className={`flex justify-between gap-6 px-2 py-1.5 ${item.strong ? "border-t-2 border-paper-ink text-lg font-bold" : "text-paper-muted"}`}><dt>{item.label}</dt><dd className="tabular-nums">{cell(item.value, item.type)}</dd></div>)}
        </dl>
      )}
      {doc.notes.length > 0 && <div className="mt-5 space-y-1 text-sm text-paper-muted">{doc.notes.map((note, index) => <p key={index}>{note}</p>)}</div>}
      <footer className="mt-8 flex flex-wrap items-center gap-x-3 border-t border-paper-line pt-3 text-xs text-paper-muted">
        <Mark className="size-4 text-brand" /><span className="font-bold text-brand">TILLWISE</span>
        {stamp && <span>Made {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: stamp.timezone }).format(new Date(stamp.generatedAt))} by {stamp.generatedBy}</span>}
      </footer>
    </article>
  );
}
