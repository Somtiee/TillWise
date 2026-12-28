/**
 * The mark is a receipt leaving its slot, which also draws the T of TILLWISE.
 * One colour throughout (currentColor), so it works on any ground.
 */
export const MARK_SLOT = "M2 4h28v6.5H2z";
export const MARK_PAPER = "M10.5 13h11v16l-2.75-2.6L16 29l-2.75-2.6L10.5 29z";
export const WORDMARK =
  "M8.82 20V4.38H0.72V-0.04H22.3V4.38H14.2V20ZM26.03 20V-0.04H31.41V20ZM36.87 20V-0.04H42.26V15.58H54.33V20ZM58.04 20V-0.04H63.42V15.58H75.5V20ZM83.06 20 77 -0.04H82.66L85.8 11.16Q85.94 11.56 86.06 12.12Q86.18 12.67 86.31 13.22Q86.43 13.78 86.5 14.18H86.68Q86.73 13.85 86.82 13.44Q86.9 13.03 86.99 12.61Q87.07 12.18 87.16 11.8Q87.25 11.42 87.31 11.16L90.26 -0.04H96.98L99.94 11.16Q100.04 11.52 100.16 12.06Q100.28 12.61 100.4 13.18Q100.52 13.74 100.59 14.18H100.76Q100.83 13.86 100.93 13.45Q101.02 13.05 101.12 12.64Q101.22 12.22 101.31 11.84Q101.41 11.46 101.49 11.16L104.64 -0.04H109.79L103.71 20H97.43L94.12 7.86Q94.01 7.43 93.88 6.9Q93.75 6.38 93.66 5.88Q93.56 5.38 93.5 5.03H93.35Q93.28 5.43 93.16 5.96Q93.04 6.5 92.93 7Q92.81 7.5 92.71 7.86L89.46 20ZM113.04 20V-0.04H118.43V20ZM133.7 20.35Q131.45 20.35 129.49 20.05Q127.53 19.74 126.05 19.01Q124.57 18.27 123.73 16.99Q122.89 15.71 122.89 13.77Q122.89 13.7 122.9 13.59Q122.9 13.48 122.92 13.39H128.19Q128.17 13.5 128.16 13.64Q128.15 13.77 128.15 13.91Q128.15 14.81 128.8 15.36Q129.44 15.91 130.63 16.14Q131.81 16.38 133.39 16.38Q134.11 16.38 134.82 16.32Q135.53 16.27 136.16 16.14Q136.79 16.01 137.29 15.79Q137.78 15.57 138.06 15.24Q138.34 14.91 138.34 14.46Q138.34 13.78 137.72 13.37Q137.09 12.97 136.02 12.71Q134.95 12.45 133.61 12.24Q132.28 12.04 130.85 11.78Q129.42 11.52 128.09 11.09Q126.76 10.66 125.69 9.98Q124.62 9.29 123.99 8.23Q123.36 7.16 123.36 5.63Q123.36 4.08 124.1 2.95Q124.84 1.81 126.19 1.07Q127.54 0.33 129.38 -0.03Q131.22 -0.39 133.41 -0.39Q135.62 -0.39 137.42 -0.02Q139.22 0.35 140.51 1.09Q141.8 1.84 142.49 2.95Q143.19 4.07 143.19 5.56V5.96H137.98V5.7Q137.98 5.06 137.46 4.56Q136.94 4.07 135.96 3.78Q134.99 3.49 133.63 3.49Q132.01 3.49 130.96 3.71Q129.9 3.93 129.39 4.33Q128.89 4.73 128.89 5.22Q128.89 5.84 129.51 6.23Q130.14 6.61 131.21 6.84Q132.28 7.08 133.62 7.28Q134.95 7.48 136.38 7.74Q137.8 8 139.14 8.41Q140.47 8.82 141.54 9.5Q142.61 10.18 143.24 11.21Q143.87 12.24 143.87 13.73Q143.87 16.11 142.56 17.57Q141.25 19.03 138.96 19.69Q136.66 20.35 133.7 20.35ZM148.21 20V-0.04H167.71V4.1H153.6V7.81H166V11.85H153.6V15.86H167.93V20Z";

export function Mark({ className, busy = false }: { className?: string; busy?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden className={className}>
      <path d={MARK_SLOT} />
      {/* The paper is clipped at the slot, so it appears to be printed when it moves. */}
      <svg x="0" y="13" width="32" height="19" viewBox="0 13 32 19">
        <path d={MARK_PAPER} style={busy ? { animation: "feed 1.1s var(--curve-print) infinite" } : undefined} />
      </svg>
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 -0.4 168.6 20.8" fill="currentColor" role="img" aria-label="TILLWISE" className={className}>
      <path d={WORDMARK} />
    </svg>
  );
}

export function Logo({ className = "h-7" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Mark className="h-full w-auto text-brand" />
      <Wordmark className="h-[52%] w-auto" />
    </span>
  );
}
