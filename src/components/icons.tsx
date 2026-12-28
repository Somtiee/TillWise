/**
 * TILLWISE icons: a 24px grid, one 1.75px stroke, square ends and mitred corners like the logo.
 * Paper objects (transactions, approvals) share the logo's torn edge.
 */
const TORN = "M6 3h12v17.6l-2-1.7-2 1.7-2-1.7-2 1.7-2-1.7-2 1.7z";

const PATHS = {
  overview: "M4 4h7v9H4zM14.5 4H20v5h-5.5zM14.5 12.5H20V20h-5.5zM4 16.5h7V20H4z",
  transactions: `${TORN}M9.5 8h5M9.5 12h5`,
  inventory: "M4 7.8 12 4l8 3.8v8.6L12 20l-8-3.6zM4 7.8l8 3.7 8-3.7M12 11.5V20",
  customers: "M9 11.5a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM3 20v-1a4.5 4.5 0 0 1 4.5-4.5h3A4.5 4.5 0 0 1 15 19v1M15.5 4.6a3.6 3.6 0 0 1 0 6.6M18 14.7a4.5 4.5 0 0 1 3 4.3v1",
  suppliers: "M5 17H3V6h11v11h-4M14 10h4l3 3.2V17h-1M15.4 17H14M7.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  documents: "M6 3h8l4.5 4.5V21H6zM14 3v4.5h4.5M9 12.5h6.5M9 16.5h4",
  reports: "M3.5 20.5h17M6.5 17v-4.5M12 17V4M17.5 17V8.5",
  settings: "M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20M15 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  approvals: `${TORN}M9.2 11l2.1 2.1 3.8-4.3`,
  search: "M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.8 15.8 20.5 20.5",
  bell: "M6.5 16.5v-6a5.5 5.5 0 0 1 11 0v6l2 1.5h-15zM10 21h4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  menu: "M4 7h16M4 12h16M4 17h10",
  down: "M6 9.5l6 6 6-6",
  right: "M9.5 6l6 6-6 6",
  switch: "M8 9.5 12 5.5l4 4M8 14.5l4 4 4-4",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
  moon: "M20 14.2A8.3 8.3 0 0 1 9.8 4 8.3 8.3 0 1 0 20 14.2z",
  system: "M3.5 5h17v11.5h-17zM9 20h6M12 16.5V20",
  sidebar: "M3.5 5h17v14h-17zM9.5 5v14",
  send: "M12 20V5.5M6 11l6-6 6 6",
  stop: "M7 7h10v10H7z",
  mic: "M12 14.5a3 3 0 0 0 3-3v-5a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3",
  upload: "M12 15.5V4.5M7 9l5-5 5 5M4 15v5h16v-5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 4.2 21 20H3zM12 10v4.5M12 16.6v.6",
  in: "M17.5 6.5l-11 11M6.5 9.5v8h8",
  out: "M6.5 17.5l11-11M9.5 6.5h8v8",
  count: "M5 5h14v16H5zM9 3h6v4H9zM9 14l2 2 4-4.2",
  table: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 10v9",
  chart: "M3.5 12h17M7 12V6M12 12V4M17 12V8M7 15v2M12 15v5M17 15v3",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5v-1a4.5 4.5 0 0 1 4.5-4.5h6a4.5 4.5 0 0 1 4.5 4.5v1",
  lock: "M5 10.5h14V20H5zM8 10.5V8a4 4 0 0 1 8 0v2.5",
  retry: "M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4.2h-4.2",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="square" aria-hidden className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}
