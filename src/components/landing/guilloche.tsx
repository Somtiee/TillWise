/** The fine engraved waves printed on cheques and receipt books. Drawn once on the server, then only slid sideways. */
const PERIOD = 1200;
const LINES = 18;

const path = (line: number) => {
  const points: string[] = [];
  for (let x = 0; x <= PERIOD * 2; x += 30) {
    const turn = (x / PERIOD) * Math.PI * 2;
    const y = 200 + Math.sin(turn * 2 + line * 0.17) * (150 - line * 7) * Math.cos(turn + line * 0.09);
    points.push(`${x} ${y.toFixed(1)}`);
  }
  return `M${points.join("L")}`;
};
const D = Array.from({ length: LINES }, (_, line) => path(line)).join("");

export function Guilloche({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-x-0 overflow-hidden ${className}`}>
      <svg viewBox={`0 0 ${PERIOD * 2} 400`} preserveAspectRatio="none" className="guilloche h-full w-[200%] min-w-[150rem]" fill="none" stroke="white" strokeOpacity="0.13">
        <path d={D} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
