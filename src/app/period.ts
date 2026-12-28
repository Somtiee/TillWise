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

/** The same days of the month before, cut short when that month is shorter. */
export function sameDaysBefore(month: Month): { from: string; to: string } {
  const last = iso(new Date(Date.UTC(Number(month.key.slice(0, 4)), Number(month.key.slice(5)) - 1, 0)));
  const to = `${month.previous}-${month.to.slice(8)}`;
  return { from: `${month.previous}-01`, to: to < last ? to : last };
}

export const daysBefore = (date: string, days: number) => iso(new Date(Date.parse(date) - days * 86_400_000));

/** Whole-number change against an earlier figure, or null when there is nothing to compare with. */
export const changePercent = (now: number, before: number) => (before > 0 ? Math.round(((now - before) * 100) / before) : null);
