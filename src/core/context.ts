import { z } from "zod";
import type { Tx } from "@/db/client";
import { AppError } from "./errors";
import type { Permissions } from "./permissions";
import type { Role } from "./roles";

export { hasRole, type Role, ROLES } from "./roles";

export interface Business {
  id: string;
  name: string;
  /** Industry slug from `src/core/business-categories.ts`. */
  category: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  currency: string;
  timezone: string;
  address: string | null;
  logoUrl: string | null;
  preferences: Record<string, unknown>;
  expenseApprovalMinor: number;
  /** Invented records to look around in. Never mixed with a real business: it is a business of its own. */
  isDemo: boolean;
}

/** Who is acting, for which business. Built from the session only, never from request input. */
export interface Ctx {
  business: Business;
  userId: string;
  role: Role;
  /** What the owner changed for this member. Without it the role decides alone. See src/core/permissions.ts. */
  permissions?: Permissions;
  /**
   * "agent" means the copilot is acting on this user's behalf. "system" is scheduled work (src/background), which acts with
   * the owner's sight but may only run commands that change none of the business's own records.
   */
  via: "user" | "agent" | "system";
  conversationId?: string;
}

/** Context inside an open tenant transaction. */
export interface TxCtx extends Ctx {
  tx: Tx;
}

/** Today's calendar date (YYYY-MM-DD) where the business trades. */
export function today(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
}

export const dateInput = z.iso.date().describe("Calendar date, YYYY-MM-DD");

export function resolveDate(ctx: Ctx, value: string | undefined): string {
  const current = today(ctx.business.timezone);
  if (value && value > current) throw new AppError("invalid", `${value} is in the future`);
  return value ?? current;
}
