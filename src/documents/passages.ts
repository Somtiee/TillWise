/**
 * Cutting a document's text into passages short enough to find one fact in. The text of a file never changes, so cutting it
 * again gives the same passages: a passage's id is enough to find its words, and they are kept only once, in Postgres.
 */
export interface Chunk { position: number; page: number | null; content: string }
export interface Passage { id: string; page: number | null; text: string }

const LENGTH = 1_200;
const OVERLAP = 200;
/** The passage made from what TILLWISE knows about a document. Pictures and scans have only this one. */
export const DETAILS = "details";

export const passageId = (documentId: string, position: number, part: number) => `${documentId}:${position}:${part}`;

export function readPassageId(id: string): { documentId: string; position: number; part: number } | { documentId: string; position: null } | null {
  const match = /^([0-9a-f-]{36}):(?:(\d{1,6}):(\d{1,6})|details)$/.exec(id);
  if (!match) return null;
  return match[2] ? { documentId: match[1]!, position: Number(match[2]), part: Number(match[3]) } : { documentId: match[1]!, position: null };
}

/** Pieces that end where a line, a sentence or at least a word does, each starting a little before the last one ended. */
export function cut(text: string): string[] {
  const pieces: string[] = [];
  let from = 0;
  while (from < text.length) {
    let to = Math.min(from + LENGTH, text.length);
    if (to < text.length) {
      const window = text.slice(from + LENGTH / 2, to);
      const stop = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(". ") + 1) || window.lastIndexOf(" ");
      if (stop > 0) to = from + LENGTH / 2 + stop;
    }
    const piece = text.slice(from, to).trim();
    if (piece) pieces.push(piece);
    if (to >= text.length) break;
    const back = text.indexOf(" ", to - OVERLAP);
    from = back > from && back < to ? back + 1 : to;
  }
  return pieces;
}

export const passagesOf = (documentId: string, chunks: readonly Chunk[]): Passage[] =>
  chunks.flatMap(({ position, page, content }) => cut(content).map((text, part) => ({ id: passageId(documentId, position, part), page, text })));

/** The part of a passage a reader wants to see: around the first word they asked about, or its beginning. */
export function excerpt(text: string, question = "", length = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= length) return flat;
  const lower = flat.toLowerCase();
  const at = (question.toLowerCase().match(/[\p{L}\p{N}-]{4,}/gu) ?? []).map((word) => lower.indexOf(word.slice(0, Math.max(4, word.length - 2)))).filter((place) => place >= 0).sort((a, b) => a - b)[0] ?? 0;
  const from = Math.max(0, Math.min(at - 60, flat.length - length));
  const start = from ? flat.indexOf(" ", from) + 1 : 0;
  const end = start + length >= flat.length ? flat.length : flat.lastIndexOf(" ", start + length);
  return `${start ? "…" : ""}${flat.slice(start, end > start ? end : start + length)}${end < flat.length ? "…" : ""}`;
}

/** Where in the file the words are, as a person would say it. */
export const placeOf = (page: number | null, mimeType: string) => (page === null ? null : `${mimeType.includes("sheet") ? "Sheet" : "Page"} ${page}`);
