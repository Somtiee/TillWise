"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { flushSync } from "react-dom";
import { Segmented } from "@/components/ui/segmented";
import { type Theme, THEME_COOKIE } from "./preferences";

const remember = (name: string, value: string) => {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
};

const Context = createContext<{ theme: Theme; setTheme: (theme: Theme, from?: { x: number; y: number }) => void } | null>(null);

export function ThemeProvider({ initial, children }: { initial: Theme; children: ReactNode }) {
  const [theme, setState] = useState(initial);

  function setTheme(next: Theme, from?: { x: number; y: number }) {
    const root = document.documentElement;
    const apply = () => {
      if (next === "system") delete root.dataset.theme;
      else root.dataset.theme = next;
      flushSync(() => setState(next));
    };
    remember(THEME_COOKIE, next);
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
    root.style.setProperty("--tx", `${from?.x ?? innerWidth}px`);
    root.style.setProperty("--ty", `${from?.y ?? 0}px`);
    root.dataset.themeChange = "";
    const done = () => delete root.dataset.themeChange;
    document.startViewTransition(apply).finished.then(done, done);
  }

  return <Context value={{ theme, setTheme }}>{children}</Context>;
}

export function useTheme() {
  const value = useContext(Context);
  if (!value) throw new Error("useTheme needs ThemeProvider");
  return value;
}

const OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

export function ThemeControl({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <Segmented
      label="Theme"
      className={className}
      options={OPTIONS}
      value={theme}
      onChange={(next, event) => {
        const box = event.currentTarget.getBoundingClientRect();
        setTheme(next, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
      }}
    />
  );
}
