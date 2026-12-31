import { AppError } from "@/core/errors";
import type { Command, Operation, Query } from "@/core/operations";
import * as accounts from "./accounts";
import * as ai from "./ai";
import * as analysis from "./analysis";
import * as attention from "./attention";
import * as connections from "./connections";
import * as conversations from "./conversations";
import * as customers from "./customers";
import * as indexing from "./document-index";
import * as search from "./document-search";
import * as documents from "./documents";
import * as drafts from "./drafts";
import * as expenses from "./expenses";
import * as imports from "./imports";
import * as insights from "./insights";
import * as inventory from "./inventory";
import * as ledger from "./ledger";
import * as orders from "./orders";
import * as payments from "./payments";
import * as profile from "./profile";
import * as purchases from "./purchases";
import * as quotations from "./quotations";
import * as reminders from "./reminders";
import * as reports from "./reports";
import * as returns from "./returns";
import * as sales from "./sales";
import * as background from "./background";
import * as briefing from "./briefing";
import * as suppliers from "./suppliers";
import * as voice from "./voice";
import * as taxes from "./taxes";
import * as team from "./team";
import * as timeline from "./timeline";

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
  sales.getSale,
  payments.recordSalePayment,
  returns.returnSale,
  returns.voidReturn,
  payments.voidPayment,
  ledger.listTransactions,
  inventory.getProduct,
  inventory.updateProduct,
  inventory.updateProducts,
  inventory.listProductCategories,
  inventory.saveProductCategory,
  inventory.listStockMovements,
  inventory.stockOverview,
  inventory.recordStockLoss,
  inventory.reverseStockLoss,
  purchases.receiveStock,
  purchases.voidPurchase,
  suppliers.listSuppliers,
  suppliers.createSupplier,
  suppliers.listPurchases,
  suppliers.getPurchase,
  payments.paySupplier,
  accounts.listAccounts,
  accounts.createAccount,
  accounts.updateAccount,
  accounts.transferMoney,
  accounts.voidTransfer,
  expenses.listExpenseCategories,
  taxes.listTaxRates,
  // For screens only. The copilot does not see these.
  inventory.productCatalogue,
  inventory.setProductImage,
  drafts.listSaleDrafts,
  drafts.saveSaleDraft,
  drafts.discardSaleDraft,
  ledger.getTransaction,
  expenses.createExpenseCategory,
  expenses.updateExpenseCategory,
  taxes.createTaxRate,
  taxes.updateTaxRate,
  customers.updateCustomer,
  customers.getCustomer,
  suppliers.updateSupplier,
  suppliers.getSupplier,
  quotations.listQuotations,
  quotations.getQuotation,
  quotations.saveQuotation,
  quotations.compareQuotations,
  quotations.updateQuotationStatus,
  orders.listOrders,
  orders.getOrder,
  orders.createOrder,
  orders.approveOrder,
  orders.sendOrder,
  orders.closeOrder,
  orders.voidOrder,
  reminders.listReminders,
  reminders.createReminder,
  reminders.completeReminder,
  reminders.deleteReminder,
  customers.customerDebts,
  suppliers.supplierPayables,
  purchases.recordSupplierInvoice,
  customers.listCustomerCases,
  customers.recordCustomerCase,
  customers.resolveCustomerCase,
  attention.needsAttention,
  timeline.supplierTimeline,
  documents.listDocuments,
  documents.getDocument,
  documents.updateDocument,
  documents.linkDocument,
  documents.documentOverview,
  documents.findCopies,
  documents.findRecords,
  documents.reviewDocument,
  documents.unlinkDocument,
  documents.archiveDocuments,
  documents.createDocumentCategory,
  documents.beginUpload,
  documents.finishUpload,
  documents.failUpload,
  documents.startReading,
  documents.finishReading,
  imports.listImports,
  imports.getImport,
  imports.createImport,
  imports.updateImport,
  imports.runImport,
  imports.discardImport,
  reports.listReports,
  reports.getReport,
  reports.generateReport,
  reports.previewReport,
  reports.fileReport,
  profile.businessDetails,
  profile.updateBusinessDetails,
  profile.setBusinessLogo,
  analysis.comparePeriods,
  analysis.productPerformance,
  analysis.slowProducts,
  analysis.priceHistory,
  analysis.lastPrices,
  documents.readDocumentText,
  documents.compareDocuments,
  conversations.listConversations,
  conversations.getConversation,
  ai.setAiAnswers,
  search.searchDocuments,
  search.retrieveDocument,
  search.findSupplierInvoice,
  search.findCustomerReceipt,
  search.compareUploadedQuotations,
  indexing.indexBusinessDocument,
  indexing.reindexDocument,
  indexing.indexWaitingDocuments,
  indexing.setDocumentSearch,
  indexing.documentSearchStatus,
  connections.connectionHistory,
  connections.relocateDocument,
  voice.setVoice,
  briefing.dailyBriefing,
  team.teamMembers,
  team.teamActivity,
  team.beginInvitation,
  team.finishInvitation,
  team.cancelInvitation,
  team.changeMember,
  team.removeMember,
  background.backgroundWork,
  background.setBackgroundWork,
  team.leaveDemo,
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
