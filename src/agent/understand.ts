/** Reads dates, amounts and names out of a typed question, for the answers that use no model. Pure functions, so they can be tested alone. */
import { type Ctx, today } from "@/core/context";
import { daysBefore, firstWeekday, monthOf, sameDaysBefore } from "@/app/period";

export interface Span {
  from: string;
  to: string;
  /** Fits after a comma or "in", as in "this month". */
  label: string;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ISO = /\b(\d{4}-\d{2}-\d{2})\b/g;
const real = (date: string) => !Number.isNaN(Date.parse(date)) && new Date(Date.parse(date)).toISOString().startsWith(date);
export const daysAfter = (date: string, days: number) => daysBefore(date, -days);

export const todayFor = (ctx: Ctx) => today(ctx.business.timezone);

const month = (key: string, now: string, label: string): Span => {
  const { from, to } = monthOf(key, now);
  return { from, to, label };
};

/** The dates a question is about, or null when it names none. */
export function spanIn(ctx: Ctx, text: string): Span | null {
  const now = todayFor(ctx);
  const lower = text.toLowerCase();
  const dates = [...lower.matchAll(ISO)].map((match) => match[1]!).filter(real);
  if (dates.length >= 2) {
    const [from, to] = [...dates.slice(0, 2)].sort() as [string, string];
    return { from, to, label: `from ${from} to ${to}` };
  }
  if (dates[0]) return { from: dates[0], to: dates[0], label: `on ${dates[0]}` };
  if (/\btoday\b/.test(lower)) return { from: now, to: now, label: "today" };
  if (/\byesterday\b/.test(lower)) {
    const day = daysBefore(now, 1);
    return { from: day, to: day, label: "yesterday" };
  }
  const back = /\b(?:last|past|previous)\s+(\d{1,3})\s+(day|week|month)s?\b/.exec(lower);
  if (back) {
    const count = Math.min(Number(back[1]) * { day: 1, week: 7, month: 30 }[back[2] as "day" | "week" | "month"], 730);
    if (count > 0) return { from: daysBefore(now, count - 1), to: now, label: `in the last ${back[1]} ${back[2]}${back[1] === "1" ? "" : "s"}` };
  }
  const weekStart = daysBefore(now, ((new Date(now).getUTCDay() || 7) - firstWeekday(ctx.business.country) + 7) % 7);
  if (/\bthis week\b/.test(lower)) return { from: weekStart, to: now, label: "this week" };
  if (/\blast week\b/.test(lower)) return { from: daysBefore(weekStart, 7), to: daysBefore(weekStart, 1), label: "last week" };
  if (/\bthis month\b/.test(lower)) return month(now.slice(0, 7), now, "this month");
  if (/\b(?:last|previous) month\b/.test(lower)) return month(monthOf(undefined, now).previous, now, "last month");
  const year = now.slice(0, 4);
  if (/\b(this|last|previous|past) quarter\b/.test(lower)) {
    const start = Number(year) * 4 + Math.floor((Number(now.slice(5, 7)) - 1) / 3);
    const first = (quarter: number) => `${Math.floor(quarter / 4)}-${String((quarter % 4) * 3 + 1).padStart(2, "0")}-01`;
    return /\bthis quarter\b/.test(lower) ? { from: first(start), to: now, label: "this quarter" } : { from: first(start - 1), to: daysBefore(first(start), 1), label: "last quarter" };
  }
  if (/\bthis year\b/.test(lower)) return { from: `${year}-01-01`, to: now, label: "this year" };
  if (/\blast year\b/.test(lower)) return { from: `${Number(year) - 1}-01-01`, to: `${Number(year) - 1}-12-31`, label: "last year" };
  // "may" is also an ordinary word, so it only counts beside "in" or a year.
  const named = MONTHS.findIndex((name) => new RegExp(name === "may" ? "\\b(?:in|for|of) may\\b|\\bmay \\d{4}\\b" : `\\b${name}\\b`).test(lower));
  if (named >= 0) {
    const given = /\b(20\d{2})\b/.exec(lower)?.[1];
    const number = String(named + 1).padStart(2, "0");
    // A month without a year is the last one that has begun.
    const key = given ? `${given}-${number}` : `${year}-${number}` <= now.slice(0, 7) ? `${year}-${number}` : `${Number(year) - 1}-${number}`;
    if (key <= now.slice(0, 7)) return month(key, now, `in ${MONTHS[named]![0]!.toUpperCase()}${MONTHS[named]!.slice(1)}${key.startsWith(year) ? "" : ` ${key.slice(0, 4)}`}`);
  }
  return null;
}

export const thisMonth = (ctx: Ctx) => month(todayFor(ctx).slice(0, 7), todayFor(ctx), "this month");

/** The earlier period to set beside a week or a month that is still running. */
export function spanBefore(ctx: Ctx, span: Span): { beforeFrom: string; beforeTo: string } | undefined {
  if (span.label === "this week") return { beforeFrom: daysBefore(span.from, 7), beforeTo: daysBefore(span.to, 7) };
  if (span.label !== "this month") return undefined;
  const { from, to } = sameDaysBefore(monthOf(undefined, todayFor(ctx)));
  return { beforeFrom: from, beforeTo: to };
}

/** A day still to come: "tomorrow", "on Friday", "in 3 days", "next week". */
export function dayAhead(ctx: Ctx, text: string): string | null {
  const now = todayFor(ctx);
  const lower = text.toLowerCase();
  const date = [...lower.matchAll(ISO)].map((match) => match[1]!).find(real);
  if (date) return date;
  if (/\btoday\b/.test(lower)) return now;
  if (/\btomorrow\b/.test(lower)) return daysAfter(now, 1);
  const ahead = /\bin (\d{1,3}|a|one|two|three) (day|week|month)s?\b/.exec(lower);
  if (ahead) return daysAfter(now, ({ a: 1, one: 1, two: 2, three: 3 }[ahead[1]!] ?? Number(ahead[1])) * { day: 1, week: 7, month: 30 }[ahead[2] as "day" | "week" | "month"]);
  if (/\bnext week\b/.test(lower)) return daysAfter(now, 7);
  const weekday = WEEKDAYS.findIndex((name) => new RegExp(`\\b${name}\\b`).test(lower));
  if (weekday >= 0) return daysAfter(now, (weekday - new Date(now).getUTCDay() + 7) % 7 || 7);
  return null;
}


/** Spoken numbers. A run that could mean two things ("two three thousand") is not a number at all, so that nobody's money is guessed. */
const WORDS: Record<string, { value: number; unit?: boolean }> = {
  zero: { value: 0 }, one: { value: 1 }, two: { value: 2 }, three: { value: 3 }, four: { value: 4 }, five: { value: 5 }, six: { value: 6 }, seven: { value: 7 }, eight: { value: 8 }, nine: { value: 9 }, ten: { value: 10 },
  eleven: { value: 11 }, twelve: { value: 12 }, thirteen: { value: 13 }, fourteen: { value: 14 }, fifteen: { value: 15 }, sixteen: { value: 16 }, seventeen: { value: 17 }, eighteen: { value: 18 }, nineteen: { value: 19 },
  twenty: { value: 20 }, thirty: { value: 30 }, forty: { value: 40 }, fifty: { value: 50 }, sixty: { value: 60 }, seventy: { value: 70 }, eighty: { value: 80 }, ninety: { value: 90 },
  hundred: { value: 100, unit: true }, thousand: { value: 1000, unit: true }, million: { value: 1_000_000, unit: true },
};
const NUMBER_WORD = Object.keys(WORDS).join("|");
const RUN = new RegExp(String.raw`\b(?:${NUMBER_WORD})\b(?:[\s-]+(?:and\s+)?(?:${NUMBER_WORD})\b)*`, "gi");

/** The first number said in words, as digits. */
export function numberInWords(text: string): string | null {
  const run = text.match(RUN)?.[0];
  if (!run) return null;
  let total = 0, current = 0, ceiling = Infinity;
  for (const word of run.toLowerCase().split(/[\s-]+/)) {
    if (word === "and") continue;
    const { value, unit } = WORDS[word]!;
    if (!unit) {
      const fits = current === 0 || (current % 100 === 0 && value < 100) || (current % 100 >= 20 && current % 10 === 0 && value < 10);
      if (!fits) return null;
      current += value;
    } else if (value === 100) {
      if (current >= 100) return null;
      current = (current || 1) * 100;
    } else {
      if (value >= ceiling) return null;
      ceiling = value;
      total += (current || 1) * value;
      current = 0;
    }
  }
  return total + current > 0 ? String(total + current) : null;
}

/** "sold three cartons at eighteen thousand" as it would have been typed. */
export const withDigits = (text: string) =>
  text
    .replace(RUN, (run) => numberInWords(run) ?? run)
    .replace(/\b(\d+) and a half\b/gi, "$1.5")
    .replace(/\b(\d) hundred\b/gi, "$100");

const FIGURE = String.raw`(?:₦|ngn\s?|gh₵|ghs\s?|\$|£|€|₹)?\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,3})?\s?(k|m|thousand|million)?\b`;

/** "5k" and "5,000" both become "5000". The digits are moved, never multiplied, so nothing is rounded. */
function plain(match: RegExpExecArray): string {
  const [, whole, fraction = "", unit] = match;
  const digits = whole!.replaceAll(",", "");
  if (!unit) return digits + fraction;
  const shift = /^(m|million)$/i.test(unit) ? 6 : 3;
  const decimals = fraction.slice(1);
  const moved = `${digits}${decimals.slice(0, shift).padEnd(shift, "0")}`;
  return `${moved.replace(/^0+(?=\d)/, "")}${decimals.length > shift ? `.${decimals.slice(shift)}` : ""}`;
}

export function amountIn(text: string, after = ""): string | null {
  const match = new RegExp(after + FIGURE, "i").exec(text);
  if (match) return plain(match);
  // Spoken numbers: "twelve thousand naira", "five hundred" after a "for"/"of"/"at".
  const narrowed = after ? new RegExp(`${after}([^.?!]{0,80})`, "i").exec(text)?.[1] ?? text : text;
  return numberInWords(narrowed);
}

export const methodIn = (text: string) =>
  /\bcash\b/i.test(text) ? "cash" : /\b(transfer(?:red)?|bank)\b/i.test(text) ? "transfer" : /\b(card|pos)\b/i.test(text) ? "card" : null;

/** Words that are part of asking, not part of a name. */
const ASKING = new Set(
  `a about am are add after again against ago all also am an and any arrived as ask at available balance be been before best between bills business buy by can card cash check compare compared could count counted create credit current currently customer customers date day days debt did do document documents does draft due each entry expense expenses expired file files find follow followup for from full get give goods got had has have her him his history how i in inventory invoice invoices is issue it its last left let like list look lost low made make many march me message money month months more most much my need new next not note now of off on one open order ordered orders our out outstanding overdue owe owed owes owing paid paper papers past pay payment payments per please po po's pos prepare previous price prices product products purchase purchased purchases quantity quotation quotations quote quoted quotes receipt receipts receive received recent recently record recorded remind reminder report reports restock sale sales save see sell sent show since sold some spent statement still stock summarise summarize summary supplier suppliers take tell than that the their them then there they this to today tomorrow total transaction transactions transfer unit units unpaid up us value was way we week weeks were what when where which who whose why will with worth write year yesterday yet you your damaged spoilt spoiled stolen broken bags bag tins tin cartons carton packs pack bottles bottle kg kilos kilo pieces piece boxes box crates crate litres litre dozen
  january february april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/),
);

/** The words of a question that could be somebody's, or something's, name. */
export function nameWords(text: string): string[] {
  const words = text.toLowerCase().replace(/['’]s\b/g, "").split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 2 && !/^\d+$/.test(word) && !ASKING.has(word));
  return [...new Set(words)].slice(0, 6);
}

/** How well a name fits: every word of the question found in it counts, and so does the whole name being there. */
export function nameScore(name: string, text: string): number {
  const [target, asked] = [name.toLowerCase(), text.toLowerCase()];
  const tokens = target.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const hits = nameWords(text).filter((word) => tokens.some((token) => token === word || token === word.replace(/e?s$/, "") || (word.length >= 4 && token.startsWith(word)))).length;
  return hits + (asked.includes(target) ? 10 : 0);
}

export interface Line {
  quantity: string;
  words: string;
}

/** "2 bags of rice and 3 tins of tomato" as two lines. Null when no quantity is given. */
export function linesIn(text: string): Line[] | null {
  const lines = text.split(/,\s+|\s+and\s+|\s*\+\s*|\s*&\s*/i).flatMap((part) => {
    const match = /(\d+(?:\.\d{1,3})?)\s*(?:x\s*)?(.+)/i.exec(part.trim());
    return match ? [{ quantity: match[1]!, words: match[2]!.trim() }] : [];
  });
  return lines.length ? lines : null;
}
