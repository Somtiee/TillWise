/** Calendar months as inclusive date ranges. Dates stay YYYY-MM-DD strings in the business's own timezone. */
export interface Month {
  key: string;
  label: string;
  from: string;
  to: string;
  previous: string;
  next: string | null;
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

export function monthOf(value: string | undefined, today: string): Month {
  const current = today.slice(0, 7);
  const key = value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value <= current ? value : current;
  const [year, month] = key.split("-").map(Number) as [number, number];
  return {
    key,
    label: new Intl.DateTimeFormat("en", { month: "long", ...(key.slice(0, 4) !== current.slice(0, 4) && { year: "numeric" }), timeZone: "UTC" }).format(Date.UTC(year, month - 1)),
    from: `${key}-01`,
    to: key === current ? today : iso(new Date(Date.UTC(year, month, 0))),
    previous: iso(new Date(Date.UTC(year, month - 2, 1))).slice(0, 7),
    next: key === current ? null : iso(new Date(Date.UTC(year, month, 1))).slice(0, 7),
  };
}

export const PERIODS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last-month", label: "Last month" },
  { value: "custom", label: "Chosen dates" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["value"];

export interface Period {
  key: PeriodKey;
  label: string;
  from: string;
  to: string;
}

/** 1 is Monday and 7 is Sunday. Shops in different countries start their week on different days. */
export function firstWeekday(country: string): number {
  const locale = new Intl.Locale(`en-${country}`) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
  return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
}

const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** The period an address asks for. Anything it can't read falls back to this month. */
export function periodOf(params: Record<string, unknown>, today: string, weekStart: number): Period {
  const month = monthOf(undefined, today);
  switch (params.period) {
    case "today":
      return { key: "today", label: "Today", from: today, to: today };
    case "yesterday": {
      const day = daysBefore(today, 1);
      return { key: "yesterday", label: "Yesterday", from: day, to: day };
    }
    case "week": {
      const weekday = new Date(today).getUTCDay() || 7;
      return { key: "week", label: "This week", from: daysBefore(today, (weekday - weekStart + 7) % 7), to: today };
    }
    case "last-month": {
      const last = monthOf(month.previous, today);
      return { key: "last-month", label: last.label, from: last.from, to: last.to };
    }
    case "custom":
      if (isDate(params.from) && isDate(params.to) && params.from <= params.to) return { key: "custom", label: "Chosen dates", from: params.from, to: params.to };
  }
  return { key: "month", label: "This month", from: month.from, to: month.to };
}

/** The same days of the month before, cut short when that month is shorter. */
export function sameDaysBefore(month: Month): { from: string; to: string } {
  const last = iso(new Date(Date.UTC(Number(month.key.slice(0, 4)), Number(month.key.slice(5)) - 1, 0)));
  const to = `${month.previous}-${month.to.slice(8)}`;
  return { from: `${month.previous}-01`, to: to < last ? to : last };
}

export const daysBefore = (date: string, days: number) => iso(new Date(Date.parse(date) - days * 86_400_000));

/** Whole-number change against an earlier figure, or null when there is nothing to compare with. */
export const changePercent = (now: number, before: number) => (before > 0 ? Math.round(((now - before) * 100) / before) : null);
