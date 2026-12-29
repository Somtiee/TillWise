import type { IconName } from "@/components/icons";
import type { FieldName } from "@/documents/extraction";

/** Used by pages on the server too, so it stays out of the client files. */
const LOOKS: Record<string, { icon: IconName; name: string }> = {
  "application/pdf": { icon: "documents", name: "PDF" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { icon: "documents", name: "Word" },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { icon: "table", name: "Excel" },
  "text/csv": { icon: "table", name: "CSV" },
  "text/plain": { icon: "documents", name: "Text" },
};
export const fileLook = (mimeType: string) => LOOKS[mimeType] ?? { icon: "image" as const, name: mimeType.replace("image/", "").toUpperCase().replace("JPEG", "JPG") };
export const isSheet = (mimeType: string) => LOOKS[mimeType]?.icon === "table";

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const [size, unit] = bytes < 1024 * 1024 ? [bytes / 1024, "KB"] : [bytes / 1024 / 1024, "MB"];
  return `${size < 10 ? Math.round(size * 10) / 10 : Math.round(size)} ${unit}`;
}

/** Where a file is kept, as a person would say it. */
export const storeName = (store: string) => ({ local: "This server’s disk", box: "Box" })[store] ?? store;

export const FIELD_LABELS: Record<FieldName, string> = {
  supplier: "Supplier", customer: "Customer", invoiceNumber: "Invoice or receipt number", invoiceDate: "Date on it", dueDate: "Pay it by", subtotal: "Subtotal", tax: "Tax", total: "Total", paymentTerms: "Payment terms",
};
