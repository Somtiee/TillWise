import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { parseTheme, SIDEBAR_COOKIE, THEME_COOKIE } from "@/components/shell/preferences";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
  title: { default: "TILLWISE", template: "%s · TILLWISE" },
  description: "Your AI Business Operations Manager.",
  applicationName: "TILLWISE",
  appleWebApp: { capable: true, title: "TILLWISE", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#161929" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const theme = parseTheme(store.get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme === "system" ? undefined : theme} data-sidebar={store.get(SIDEBAR_COOKIE)?.value === "closed" ? "closed" : "open"}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
