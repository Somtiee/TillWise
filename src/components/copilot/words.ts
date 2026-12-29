/** What the person reads for each tool, and what they can ask. Plain data, so any screen can use it. */

const STEPS: Record<string, string> = {
  business_summary: "Totals for the dates", compare_periods: "Two periods", daily_totals: "Each day", list_sales: "Sales", get_sale: "The sale", list_expenses: "Expenses", list_expense_categories: "Expense categories",
  list_transactions: "Records", list_accounts: "Cash and bank", list_products: "Products", get_product: "The product", list_stock_movements: "Stock history", stock_overview: "Stock levels", product_performance: "What sold", slow_products: "Slow stock",
  list_customers: "Customers", get_customer: "The customer", customer_debts: "Unpaid sales", list_suppliers: "Suppliers", get_supplier: "The supplier", supplier_payables: "Supplier bills", list_purchases: "Deliveries", get_purchase: "The delivery",
  list_quotations: "Quotations", get_quotation: "The quotation", compare_quotations: "Quotations side by side", quotation_price_history: "Prices paid before", last_prices_paid: "Last prices paid", list_purchase_orders: "Purchase orders", get_purchase_order: "The order",
  list_documents: "Documents", get_document: "The document", read_document_text: "The document's text", compare_documents: "Two documents", search_documents: "Inside your documents", retrieve_document: "The document",
  find_supplier_invoice: "Supplier invoices", find_customer_receipt: "Receipts", compare_uploaded_quotations: "Uploaded quotations", index_business_document: "Indexing the document", reindex_document: "Indexing the document again", list_reports: "Reports", get_report: "The report", generate_report: "Making the paper",
  needs_attention: "What needs you", list_reminders: "Reminders", list_approvals: "Requests waiting", list_activity: "Activity", supplier_timeline: "Supplier history", list_customer_cases: "Customer cases", list_tax_rates: "Taxes", business_details: "Business details",
  record_sale: "Sale draft", record_expense: "Expense draft", record_customer_payment: "Payment draft", record_sale_payment: "Payment draft", pay_supplier: "Payment draft", create_purchase_order: "Order draft", create_reminder: "Reminder draft",
  adjust_stock: "Stock count draft", record_stock_loss: "Stock loss draft", receive_stock: "Delivery draft", transfer_money: "Transfer draft", create_product: "Product draft", create_customer: "Customer draft", create_supplier: "Supplier draft",
};
export const stepLabel = (name: string) => STEPS[name] ?? name.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());

interface Topic {
  key: string;
  label: string;
  /** Without `staff`, a question needs figures that only managers and the owner see. */
  questions: { text: string; staff?: true }[];
}
export const TOPICS: Topic[] = [
  { key: "money", label: "Money", questions: [{ text: "How is this month going?" }, { text: "How does this month compare with last month?" }, { text: "What is my current recorded cash position?" }, { text: "What are my biggest operating expenses?" }] },
  { key: "stock", label: "Stock", questions: [{ text: "Which products are running low?", staff: true }, { text: "Which products sold best this month?" }, { text: "Which products have not moved recently?" }, { text: "What is the value of my inventory?" }] },
  { key: "people", label: "People", questions: [{ text: "Who owes me money?", staff: true }, { text: "Which supplier invoices are outstanding?" }, { text: "Which purchase orders have not been fully received?" }, { text: "Compare the current quotation with past prices" }] },
  { key: "papers", label: "Papers", questions: [{ text: "Prepare my monthly business report" }, { text: "Generate an inventory valuation report" }, { text: "Find an invoice from a supplier", staff: true }, { text: "Summarise a quotation" }, { text: "Which document mentions the delivery fee?", staff: true }] },
  { key: "entries", label: "Entries", questions: [{ text: "Record 2 bags of rice sold for cash", staff: true }, { text: "I spent 5,000 on fuel, cash", staff: true }, { text: "Create a purchase order for 10 bags of rice" }, { text: "Remind me to call the bank tomorrow", staff: true }] },
];
export const topicsFor = (isManager: boolean) =>
  TOPICS.map((topic) => ({ ...topic, questions: topic.questions.filter((question) => isManager || question.staff).map(({ text }) => text) })).filter((topic) => topic.questions.length > 0);
