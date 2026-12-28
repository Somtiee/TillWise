/** Display preferences live in cookies, so the server renders the right theme and sidebar and nothing flashes. */
export const THEME_COOKIE = "tw_theme";
export const SIDEBAR_COOKIE = "tw_sidebar";
export type Theme = "light" | "dark" | "system";

export const parseTheme = (value: string | undefined): Theme => (value === "light" || value === "dark" ? value : "system");
