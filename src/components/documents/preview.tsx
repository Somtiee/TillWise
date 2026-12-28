"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Empty, Skeleton } from "@/components/ui/states";
import { isSheet } from "./look";

/**
 * Draws a document from its bytes. The server only ever sends a file as a download, so nothing inside one can run as a
 * page here: a PDF is painted onto a canvas, a picture is an <img>, and everything else is shown as the text read from it.
 */
export function Preview({ src, mimeType, title, text }: { src: string; mimeType: string; title: string; text: string | null }) {
  if (mimeType === "application/pdf") return <Pdf src={src} title={title} />;
  if (mimeType.startsWith("image/")) return <Picture src={src} title={title} />;
  if (!text) return <Empty icon="documents" title="Nothing to show yet">The preview appears once the file has been read. You can download it now.</Empty>;
  return isSheet(mimeType) ? <Table text={text} title={title} /> : <pre className="max-h-[42rem] overflow-auto p-4 font-sans text-sm whitespace-pre-wrap sm:p-5">{text}</pre>;
}

function useBytes(src: string) {
  const [state, setState] = useState<{ blob?: Blob; error?: string }>({});
  useEffect(() => {
    const abort = new AbortController();
    fetch(src, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? "The file could not be opened");
        return response.blob();
      })
      .then((blob) => setState({ blob }), (error: Error) => abort.signal.aborted || setState({ error: error.message }));
    return () => abort.abort();
  }, [src]);
  return state;
}

const Loading = () => <div role="status" aria-label="Opening the file" className="p-4 sm:p-5"><Skeleton className="mx-auto aspect-[1/1.4] w-full max-w-xl" /></div>;
const Broken = ({ error }: { error: string }) => <Empty icon="alert" title="It could not be shown here">{error}. You can still download it.</Empty>;

function Picture({ src, title }: { src: string; title: string }) {
  const { blob, error } = useBytes(src);
  const [url, setUrl] = useState<string | null>(null);
  const [near, setNear] = useState(false);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  if (error || bad) return <Broken error={error ?? "The picture is damaged"} />;
  if (!url) return <Loading />;
  return (
    <button type="button" aria-label={near ? "Fit to the page" : "Look closer"} onClick={() => setNear(!near)} className={`block max-h-[46rem] w-full overflow-auto p-3 sm:p-4 ${near ? "cursor-zoom-out" : "cursor-zoom-in"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={title} onError={() => setBad(true)} className={`mx-auto rounded-sm ${near ? "max-w-none" : "max-h-[40rem] max-w-full"}`} />
    </button>
  );
}

function Pdf({ src, title }: { src: string; title: string }) {
  const { blob, error } = useBytes(src);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState(3);
  useEffect(() => {
    if (!blob) return;
    let gone = false;
    let close: (() => void) | undefined;
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
        close = () => void task.destroy();
        const opened = await task.promise;
        if (gone) close();
        else setPdf(opened);
      } catch (failure) {
        if (!gone) setProblem((failure as Error).name === "PasswordException" ? "It is locked with a password" : "The file is damaged");
      }
    })();
    return () => {
      gone = true;
      close?.();
    };
  }, [blob]);
  if (error || problem) return <Broken error={(error ?? problem)!} />;
  if (!pdf) return <Loading />;
  return (
    <div className="max-h-[52rem] space-y-3 overflow-auto bg-sunken p-3 sm:p-4">
      {Array.from({ length: Math.min(shown, pdf.numPages) }, (_, index) => <PdfPage key={index} pdf={pdf} number={index + 1} label={`${title}, page ${index + 1} of ${pdf.numPages}`} />)}
      {shown < pdf.numPages && <div className="flex justify-center pb-1"><Button onClick={() => setShown(shown + 10)}>Show more pages ({pdf.numPages - shown} left)</Button></div>}
    </div>
  );
}

function PdfPage({ pdf, number, label }: { pdf: PDFDocumentProxy; number: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancel: (() => void) | undefined;
    let gone = false;
    void (async () => {
      const page = await pdf.getPage(number);
      const target = canvas.current;
      if (gone || !target) return;
      // Wide enough to read when zoomed in on a phone, and no wider, because old phones run out of memory.
      const width = Math.min(1600, Math.max(900, target.clientWidth * Math.min(window.devicePixelRatio, 2)));
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      target.width = viewport.width;
      target.height = viewport.height;
      const drawing = page.render({ canvas: target, viewport });
      cancel = () => drawing.cancel();
      await drawing.promise;
      setReady(true);
    })().catch(() => undefined);
    return () => {
      gone = true;
      cancel?.();
    };
  }, [pdf, number]);
  return <canvas ref={canvas} role="img" aria-label={label} className={`mx-auto block w-full max-w-3xl bg-paper shadow-card transition-opacity duration-300 ${ready ? "" : "min-h-96 opacity-60"}`} />;
}

function Table({ text, title }: { text: string; title: string }) {
  const rows = text.split("\n").map((line) => line.split("\t"));
  const width = Math.max(...rows.map((row) => row.length));
  return (
    <div className="max-h-[42rem] overflow-auto">
      <table aria-label={title} className="min-w-full text-sm">
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-line first:sticky first:top-0 first:bg-surface first:font-semibold">
              <td aria-hidden className="bg-page px-2 py-1.5 text-right text-xs text-muted tabular-nums select-none">{index + 1}</td>
              {Array.from({ length: width }, (_, column) => <td key={column} className="max-w-64 truncate px-3 py-1.5 whitespace-nowrap">{row[column]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted"><Icon name="table" className="size-4" />The start of the file. Download it to see everything.</p>
    </div>
  );
}
