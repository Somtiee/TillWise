import { and, asc, between, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { accountBalances, accounts, accountTransfers, expenses, payments } from "@/db/schema";
import { type Ctx, dateInput, resolveDate, type TxCtx } from "@/core/context";
import { can } from "@/core/permissions";
import { AppError } from "@/core/errors";
import { amountInput, parseAmount } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { cash, idInput, methodInput, nameInput, noteInput, reasonInput, sum, voidedNow } from "./shared";

export const accountInput = idInput.optional().describe("Account from list_accounts. Defaults to the cash account for cash, otherwise the bank account");

export async function loadAccount(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(accounts).where(eq(accounts.id, id));
  const [account] = await (lock ? query.for("update") : query);
  if (!account) throw new AppError("not_found", "Account not found");
  return account;
}

/** The account named, or the usual one for the way the money moved. */
export async function resolveAccount(ctx: TxCtx, method: z.output<typeof methodInput>, id?: string) {
  if (id) {
    const account = await loadAccount(ctx, id);
    if (account.archivedAt) throw new AppError("conflict", `${account.name} is closed. Choose another account`);
    return account;
  }
  const wanted = method === "cash" ? "cash" : "bank";
  const [account] = await ctx.tx
    .select()
    .from(accounts)
    .where(isNull(accounts.archivedAt))
    .orderBy(desc(sql`${accounts.kind} = ${wanted}`), asc(accounts.createdAt), asc(accounts.name))
    .limit(1);
  if (!account) throw new AppError("conflict", "Add a cash or bank account first");
  return account;
}

export const listAccounts = defineQuery({
  name: "list_accounts",
  description:
    "Cash and bank accounts with the balance recorded for each: opening balance, money in, money out and transfers between accounts. A period limits the movements, not the balance.",
  input: z.object({
    from: dateInput.optional(),
    to: dateInput.optional(),
    includeClosed: z.boolean().default(false),
  }),
  minRole: "staff",
  async run(ctx, input) {
    const { tx } = ctx;
    const rows = await tx
      .select({ account: accounts, balance: accountBalances.balanceMinor })
      .from(accounts)
      .innerJoin(accountBalances, eq(accountBalances.accountId, accounts.id))
      .where(input.includeClosed ? undefined : isNull(accounts.archivedAt))
      .orderBy(asc(accounts.kind), asc(accounts.createdAt), asc(accounts.name));
    const basic = rows.map(({ account }) => ({ id: account.id, name: account.name, kind: account.kind, closed: account.archivedAt !== null }));
    // Staff choose an account when they record something, but balances are for managers.
    if (!can(ctx, "see_finances")) return basic;

    const from = input.from ?? "0001-01-01";
    const to = input.to ?? "9999-12-31";
    const paid = await tx
      .select({ id: payments.accountId, direction: payments.direction, total: sum(payments.amountMinor) })
      .from(payments)
      .where(and(eq(payments.status, "posted"), between(payments.occurredOn, from, to)))
      .groupBy(payments.accountId, payments.direction);
    const spent = await tx
      .select({ id: expenses.accountId, total: sum(expenses.amountMinor) })
      .from(expenses)
      .where(and(eq(expenses.status, "posted"), between(expenses.occurredOn, from, to)))
      .groupBy(expenses.accountId);
    const moved = await tx
      .select({ from: accountTransfers.fromAccountId, to: accountTransfers.toAccountId, total: sum(accountTransfers.amountMinor) })
      .from(accountTransfers)
      .where(and(eq(accountTransfers.status, "posted"), between(accountTransfers.occurredOn, from, to)))
      .groupBy(accountTransfers.fromAccountId, accountTransfers.toAccountId);
    const add = <Row extends { total: number }>(list: Row[], match: (row: Row) => boolean) => cash(ctx, list.filter(match).reduce((total, row) => total + row.total, 0));
    return rows.map(({ account, balance }, index) => ({
      ...basic[index]!,
      openingBalance: cash(ctx, account.openingBalanceMinor),
      moneyIn: add(paid, (row) => row.id === account.id && row.direction === "in"),
      moneyOut: cash(
        ctx,
        add(paid, (row) => row.id === account.id && row.direction === "out").minor + add(spent, (row) => row.id === account.id).minor,
      ),
      transfersIn: add(moved, (row) => row.to === account.id),
      transfersOut: add(moved, (row) => row.from === account.id),
      balance: cash(ctx, balance),
    }));
  },
});

async function requireFreeName(ctx: TxCtx, name: string, exceptId?: string) {
  const [taken] = await ctx.tx
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(sql`lower(${accounts.name}) = lower(${name})`, exceptId ? ne(accounts.id, exceptId) : undefined));
  if (taken) throw new AppError("conflict", `There is already an account called ${name}`);
}

const BALANCE_REASON = "Opening balances need the owner's approval";

export const createAccount = defineCommand({
  name: "create_account",
  description: "Add a cash box or bank account, with what it held before the first entry recorded in TILLWISE.",
  input: z.object({ name: nameInput, kind: z.enum(["cash", "bank"]), openingBalance: amountInput.default("0") }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const openingMinor = parseAmount(input.openingBalance, ctx.business.currency);
    return {
      input,
      summary: `Add ${input.kind} account ${input.name} with an opening balance of ${cash(ctx, openingMinor).display}`,
      sensitive: openingMinor ? BALANCE_REASON : null,
    };
  },
  async run(ctx, input) {
    await requireFreeName(ctx, input.name);
    const openingBalanceMinor = parseAmount(input.openingBalance, ctx.business.currency);
    const [account] = await ctx.tx
      .insert(accounts)
      .values({ businessId: ctx.business.id, name: input.name, kind: input.kind, openingBalanceMinor })
      .returning({ id: accounts.id });
    return {
      result: { accountId: account!.id },
      audit: { action: "account.created", entityType: "account", entityId: account!.id, details: { name: input.name, kind: input.kind, openingBalanceMinor } },
    };
  },
});

export const updateAccount = defineCommand({
  name: "update_account",
  description: "Rename an account, correct its opening balance, or close and reopen it. An account can be closed once it is empty.",
  input: z.object({ accountId: idInput, name: nameInput.optional(), openingBalance: amountInput.optional(), closed: z.boolean().optional() }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const account = await loadAccount(ctx, input.accountId);
    const changes = [];
    if (input.name && input.name !== account.name) changes.push(`rename it ${input.name}`);
    const openingMinor = input.openingBalance === undefined ? account.openingBalanceMinor : parseAmount(input.openingBalance, ctx.business.currency);
    const reopened = openingMinor !== account.openingBalanceMinor;
    if (reopened) changes.push(`opening balance ${cash(ctx, account.openingBalanceMinor).display} to ${cash(ctx, openingMinor).display}`);
    if (input.closed !== undefined && input.closed !== (account.archivedAt !== null)) changes.push(input.closed ? "close it" : "reopen it");
    if (!changes.length) throw new AppError("conflict", "Nothing would change");
    return { input, summary: `Change account ${account.name}: ${changes.join("; ")}`, sensitive: reopened ? BALANCE_REASON : null };
  },
  async run(ctx, input) {
    const account = await loadAccount(ctx, input.accountId, true);
    if (input.name) await requireFreeName(ctx, input.name, account.id);
    const after = {
      name: input.name ?? account.name,
      openingBalanceMinor: input.openingBalance === undefined ? account.openingBalanceMinor : parseAmount(input.openingBalance, ctx.business.currency),
      archivedAt: input.closed === undefined ? account.archivedAt : input.closed ? (account.archivedAt ?? new Date()) : null,
    };
    await ctx.tx.update(accounts).set(after).where(eq(accounts.id, account.id));
    if (input.closed) {
      const [left] = await ctx.tx.select().from(accountBalances).where(eq(accountBalances.accountId, account.id));
      if (left!.balanceMinor !== 0) throw new AppError("conflict", `${account.name} still shows ${cash(ctx, left!.balanceMinor).display}. Transfer it out before closing the account`);
    }
    return {
      result: { accountId: account.id },
      audit: {
        action: "account.changed",
        entityType: "account",
        entityId: account.id,
        details: {
          before: { name: account.name, openingBalanceMinor: account.openingBalanceMinor, closed: account.archivedAt !== null },
          after: { name: after.name, openingBalanceMinor: after.openingBalanceMinor, closed: after.archivedAt !== null },
        },
      },
    };
  },
});

export const transferMoney = defineCommand({
  name: "transfer_money",
  description: "Move money between two of the business's own accounts, such as paying cash into the bank. It is neither income nor an expense.",
  input: z.object({
    fromAccountId: idInput,
    toAccountId: idInput,
    amount: amountInput,
    occurredOn: dateInput.optional().describe("Defaults to today"),
    note: noteInput.optional(),
  }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const { from, to, amountMinor } = await readTransfer(ctx, input);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    return { input: { ...input, occurredOn }, summary: `Move ${cash(ctx, amountMinor).display} from ${from.name} to ${to.name} on ${occurredOn}`, sensitive: null };
  },
  async run(ctx, input) {
    const { from, to, amountMinor } = await readTransfer(ctx, input);
    const occurredOn = resolveDate(ctx, input.occurredOn);
    const [transfer] = await ctx.tx
      .insert(accountTransfers)
      .values({ businessId: ctx.business.id, fromAccountId: from.id, toAccountId: to.id, amountMinor, occurredOn, note: input.note, createdBy: ctx.userId })
      .returning({ id: accountTransfers.id });
    return {
      result: { transferId: transfer!.id },
      audit: { action: "transfer.recorded", entityType: "transfer", entityId: transfer!.id, details: { from: from.name, to: to.name, amountMinor, occurredOn } },
    };
  },
});

async function readTransfer(ctx: TxCtx, input: { fromAccountId: string; toAccountId: string; amount: string }) {
  if (input.fromAccountId === input.toAccountId) throw new AppError("invalid", "Choose two different accounts");
  const amountMinor = parseAmount(input.amount, ctx.business.currency);
  if (amountMinor === 0) throw new AppError("invalid", "The amount must be more than zero");
  return { from: await resolveAccount(ctx, "other", input.fromAccountId), to: await resolveAccount(ctx, "other", input.toAccountId), amountMinor };
}

export const describeTransfer = (ctx: Ctx, transfer: { amountMinor: number; occurredOn: string }) => `${cash(ctx, transfer.amountMinor).display} on ${transfer.occurredOn}`;

async function loadPostedTransfer(ctx: TxCtx, id: string, lock = false) {
  const query = ctx.tx.select().from(accountTransfers).where(eq(accountTransfers.id, id));
  const [transfer] = await (lock ? query.for("update") : query);
  if (!transfer) throw new AppError("not_found", "Transfer not found");
  if (transfer.status === "voided") throw new AppError("conflict", "This transfer is already voided");
  return transfer;
}

export const voidTransfer = defineCommand({
  name: "void_transfer",
  description: "Reverse a transfer between accounts that was recorded by mistake.",
  input: z.object({ transferId: idInput, reason: reasonInput }),
  minRole: "manager",
  financial: true,
  async prepare(ctx, input) {
    const transfer = await loadPostedTransfer(ctx, input.transferId);
    return { input, summary: `Void transfer of ${describeTransfer(ctx, transfer)}: ${input.reason}`, sensitive: "Voiding a transfer needs the owner's approval" };
  },
  async run(ctx, input) {
    const transfer = await loadPostedTransfer(ctx, input.transferId, true);
    await ctx.tx.update(accountTransfers).set(voidedNow(ctx, input.reason)).where(eq(accountTransfers.id, transfer.id));
    return {
      result: { transferId: transfer.id },
      audit: { action: "transfer.voided", entityType: "transfer", entityId: transfer.id, details: { amountMinor: transfer.amountMinor, reason: input.reason } },
    };
  },
});
