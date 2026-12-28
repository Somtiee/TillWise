/** Everything TILLWISE can write out, and what each one has to be told. Shared by the server and the screens. */
export type ReportNeed = "period" | "day" | "customer" | "supplier" | "sale" | "payment" | "order" | "draft" | "quotations";
export type ReportGroup = "Financial" | "Inventory" | "Customers" | "Suppliers" | "Papers";

export interface ReportSpec {
  title: string;
  group: ReportGroup;
  about: string;
  needs: ReportNeed[];
  /** Asked for, but can be left empty. */
  offers?: ("customer" | "supplier" | "productCategory" | "expenseCategory" | "validUntil")[];
  /** What its number starts with. */
  prefix: string;
  /** The papers a till needs. The rest shows costs, profit or what people owe, which is for managers. */
  staff?: true;
  /** Where the PDF belongs in the vault. */
  category: "financial_report" | "product_record" | "sales_invoice" | "sales_receipt" | "purchase_order" | "general";
}

export const REPORTS = {
  daily_sales: { title: "Daily sales", group: "Financial", about: "Every sale of one day, what sold, and how it was paid for.", needs: ["day"], prefix: "RPT", category: "financial_report" },
  weekly_sales: { title: "Weekly sales", group: "Financial", about: "Sales day by day, with the best sellers.", needs: ["period"], prefix: "RPT", category: "financial_report" },
  monthly_summary: { title: "Monthly business summary", group: "Financial", about: "Sales, profit, expenses and cash, beside the period before.", needs: ["period"], prefix: "RPT", category: "financial_report" },
  income_expense: { title: "Income and expense", group: "Financial", about: "What came in from trading, what it cost, and what is left.", needs: ["period"], offers: ["expenseCategory"], prefix: "RPT", category: "financial_report" },
  cash_flow: { title: "Cash flow", group: "Financial", about: "Money in and out, and how each account moved.", needs: ["period"], prefix: "RPT", category: "financial_report" },
  customer_balances: { title: "Outstanding customer balances", group: "Financial", about: "Every unpaid sale, and how late it is.", needs: [], offers: ["customer"], prefix: "RPT", category: "financial_report" },
  supplier_payables: { title: "Supplier payables", group: "Financial", about: "Every supplier bill still to pay, and how late it is.", needs: [], offers: ["supplier"], prefix: "RPT", category: "financial_report" },
  current_stock: { title: "Current stock", group: "Inventory", about: "What is on the shelf now.", needs: [], offers: ["productCategory"], prefix: "RPT", category: "product_record" },
  low_stock: { title: "Low stock", group: "Inventory", about: "Products at or under the level you set.", needs: [], offers: ["productCategory"], prefix: "RPT", category: "product_record" },
  stock_movements: { title: "Stock movement history", group: "Inventory", about: "Everything that changed your stock, and why.", needs: ["period"], offers: ["productCategory"], prefix: "RPT", category: "product_record" },
  stock_valuation: { title: "Inventory valuation", group: "Inventory", about: "What the stock is worth at cost and at your prices.", needs: [], offers: ["productCategory"], prefix: "RPT", category: "product_record" },
  product_performance: { title: "Product sales performance", group: "Inventory", about: "Quantity, sales and profit of each product.", needs: ["period"], offers: ["productCategory"], prefix: "RPT", category: "product_record" },
  customer_statement: { title: "Customer statement", group: "Customers", about: "Every sale, payment and return, with a running balance.", needs: ["customer", "period"], prefix: "CST", category: "financial_report" },
  customer_balance_statement: { title: "Outstanding balance statement", group: "Customers", about: "The sales one customer still has to pay, to send to them.", needs: ["customer"], prefix: "CST", category: "financial_report" },
  customer_activity: { title: "Customer activity", group: "Customers", about: "Who bought, how often, and how much.", needs: ["period"], prefix: "RPT", category: "financial_report" },
  supplier_statement: { title: "Supplier statement", group: "Suppliers", about: "Every delivery and payment, with a running balance.", needs: ["supplier", "period"], prefix: "SST", category: "financial_report" },
  supplier_purchases: { title: "Purchase history", group: "Suppliers", about: "Deliveries received, and what was bought.", needs: ["period"], offers: ["supplier"], prefix: "RPT", category: "financial_report" },
  quotation_comparison: { title: "Quotation comparison", group: "Suppliers", about: "Supplier quotations side by side.", needs: ["quotations"], prefix: "RPT", category: "financial_report" },
  sales_invoice: { title: "Invoice", group: "Papers", about: "A sale, to send to the customer.", needs: ["sale"], prefix: "INV", staff: true, category: "sales_invoice" },
  payment_receipt: { title: "Payment receipt", group: "Papers", about: "Proof of one payment received.", needs: ["payment"], prefix: "RCT", staff: true, category: "sales_receipt" },
  purchase_order: { title: "Purchase order", group: "Papers", about: "An order, to send to the supplier.", needs: ["order"], prefix: "PO", category: "purchase_order" },
  customer_quotation: { title: "Quotation", group: "Papers", about: "Prices offered to a customer, from a saved draft sale.", needs: ["draft"], offers: ["validUntil"], prefix: "QUO", staff: true, category: "general" },
} as const satisfies Record<string, ReportSpec>;

export type ReportKind = keyof typeof REPORTS;
export const REPORT_KINDS = Object.keys(REPORTS) as [ReportKind, ...ReportKind[]];
export const reportSpec = (kind: string): ReportSpec => REPORTS[kind as ReportKind];
export const isPaper = (kind: string) => reportSpec(kind).group === "Papers";
/** Says how things stand at one moment. Today's stock is a new paper, not a revision of yesterday's. */
export const isSnapshot = (kind: string) => !reportSpec(kind).needs.some((need) => need !== "customer" && need !== "supplier");
export const REPORT_GROUPS: ReportGroup[] = ["Financial", "Inventory", "Customers", "Suppliers"];

export interface ReportParams {
  from?: string;
  to?: string;
  customerId?: string;
  supplierId?: string;
  saleId?: string;
  paymentId?: string;
  orderId?: string;
  draftId?: string;
  quotationIds?: string[];
  productCategoryId?: string;
  expenseCategory?: string;
  validUntil?: string;
}

export interface ReportOptions {
  /** Section keys to leave out. */
  hiddenSections: string[];
  /** "section.column" keys to leave out. */
  hiddenColumns: string[];
  dateStyle: "long" | "numeric" | "iso";
  moneyStyle: "symbol" | "code" | "plain";
}

export const DEFAULT_OPTIONS: ReportOptions = { hiddenSections: [], hiddenColumns: [], dateStyle: "long", moneyStyle: "symbol" };
export const FORMATS = ["pdf", "xlsx", "csv"] as const;
export type ReportFormat = (typeof FORMATS)[number];
