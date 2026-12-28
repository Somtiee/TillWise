/** Turns a page's address into query input. The pages and the CSV exports share it, so both always mean the same rows. */
import { z } from "zod";
import { type Ctx, today } from "@/core/context";
import { CATEGORY_KEYS } from "@/documents/categories";
import { ENTRY_TYPES, type EntryType } from "@/modules/ledger";
import { firstWeekday, periodOf } from "./period";

export type Params = Record<string, string | string[] | undefined>;

export const ENTRY_LABELS: Record<EntryType, string> = {
  sale: "Sale",
  payment: "Payment in",
  return: "Return",
  refund: "Refund",
  expense: "Expense",
  purchase: "Delivery",
  supplier_payment: "Supplier payment",
  transfer: "Transfer",
  stock_loss: "Stock written off",
};

export const MOVEMENT_LABELS = {
  opening: "Opening stock",
  sale: "Sold",
  sale_void: "Sale voided",
  purchase: "Received",
  purchase_void: "Delivery voided",
  return: "Returned",
  return_void: "Return voided",
  damage: "Damaged or lost",
  correction: "Put back",
  adjustment: "Count correction",
} as const;
export type MovementKind = keyof typeof MOVEMENT_LABELS;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : undefined);
const id = (value: unknown) => (z.uuid().safeParse(value).success ? (value as string) : undefined);
const one = <const T extends string>(value: unknown, options: readonly T[]) => (options.includes(value as T) ? (value as T) : undefined);
export const pageOf = (value: unknown) => (typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1);

/** Lists show everything until someone picks a period. */
const dates = (params: Params, ctx: Ctx) => {
  if (!params.period || params.period === "all") return {};
  const { from, to } = periodOf(params, today(ctx.business.timezone), firstWeekday(ctx.business.country));
  return { from, to };
};

export const catalogueFilters = (params: Params) => ({
  search: text(params.q),
  category: params.category === "none" ? "none" : id(params.category),
  stock: one(params.show, ["low", "out", "in"]),
  status: one(params.status, ["active", "inactive", "all"]),
  sort: one(params.sort, ["name", "price", "stock", "value", "newest", "popular"]),
});

export const movementFilters = (params: Params, ctx: Ctx) => ({
  productId: id(params.product),
  kind: one(params.kind, Object.keys(MOVEMENT_LABELS) as MovementKind[]),
  ...dates(params, ctx),
});

export const ledgerFilters = (params: Params, ctx: Ctx) => {
  const type = one(params.type, ENTRY_TYPES);
  return {
    search: text(params.q),
    types: type && [type],
    status: one(params.status, ["recorded", "owing", "voided"]),
    method: one(params.method, ["cash", "transfer", "card", "other"]),
    accountId: id(params.account),
    sort: one(params.sort, ["newest", "oldest", "largest", "smallest"]),
    ...dates(params, ctx),
  };
};

export const documentFilters = (params: Params, ctx: Ctx) => ({
  search: text(params.q),
  category: one(params.category, CATEGORY_KEYS) ?? id(params.category),
  status: one(params.status, ["uploaded", "queued", "processing", "awaiting_review", "approved", "linked", "failed"]),
  origin: one(params.origin, ["uploaded", "generated"]),
  customerId: id(params.customer),
  supplierId: id(params.supplier),
  archived: params.show === "archived",
  sort: one(params.sort, ["newest", "oldest", "name", "date", "largest"]),
  ...dates(params, ctx),
});
