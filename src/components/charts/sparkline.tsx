/** Shape only: the tile beside it carries the figure, and the chart below carries the days. */
export function Sparkline({ values, tone = "in", className = "h-9 w-full" }: { values: number[]; tone?: "in" | "out"; className?: string }) {
  const top = Math.max(...values, 1);
  const points = values.map((value, index) => [(index / Math.max(values.length - 1, 1)) * 100, 29 - (value / top) * 26] as const);
  const line = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden className={`${className} ${tone === "in" ? "text-in" : "text-out"}`}>
      <path d={`${line}L100 30L0 30Z`} fill="currentColor" className="animate-[fade_600ms_900ms_backwards] opacity-10" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" className="animate-[wipe_900ms_var(--curve-print)_350ms_backwards]" />
    </svg>
  );
}
