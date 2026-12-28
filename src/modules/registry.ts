import { AppError } from "@/core/errors";
import type { Command, Operation, Query } from "@/core/operations";
import * as customers from "./customers";
import * as expenses from "./expenses";
import * as insights from "./insights";
import * as inventory from "./inventory";
import * as sales from "./sales";

/** Order is part of the copilot's cached prompt prefix: append, don't reorder. */
export const operations: readonly Operation[] = [
  insights.businessSummary,
  sales.listSales,
  sales.recordSale,
  sales.voidSale,
  expenses.listExpenses,
  expenses.recordExpense,
  expenses.voidExpense,
  inventory.listProducts,
  inventory.createProduct,
  inventory.adjustStock,
  customers.listCustomers,
  customers.createCustomer,
  customers.recordCustomerPayment,
  insights.listApprovals,
  insights.listActivity,
  insights.dailyTotals,
];

const byName = new Map(operations.map((operation) => [operation.name, operation]));

export const findOperation = (name: string) => byName.get(name);

export function findCommand(name: string): Command {
  const operation = byName.get(name);
  if (operation?.kind !== "command") throw new AppError("not_found", `Unknown command: ${name}`);
  return operation;
}

export function findQuery(name: string): Query {
  const operation = byName.get(name);
  if (operation?.kind !== "query") throw new AppError("not_found", `Unknown query: ${name}`);
  return operation;
}
