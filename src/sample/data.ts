/**
 * PRESENTATION DATA ONLY. Nothing here is a business record and nothing here may be mixed with one.
 *
 * It previews modules that are not built yet, is rendered only inside <SampleFrame>, and is deleted as each
 * module arrives (docs/ROADMAP.md). Never import it from src/modules, src/agent or src/app/api.
 */
export const sampleSuppliers = [
  { id: "s1", name: "Northgate Grains", supplies: "Rice, beans, maize", lastOrder: "12 Dec", weOwe: "₦186,000.00", status: "Delivery due" },
  { id: "s2", name: "Palmline Oils", supplies: "Vegetable oil", lastOrder: "4 Dec", weOwe: "Settled", status: "Delivered" },
  { id: "s3", name: "Sweetwater Packaging", supplies: "Bags, labels", lastOrder: "28 Nov", weOwe: "₦22,400.00", status: "Delivered" },
];

export const sampleDocuments = [
  { id: "d1", name: "Northgate invoice 0412.pdf", kind: "Invoice", added: "12 Dec", size: "184 KB" },
  { id: "d2", name: "Shop lease 2026.pdf", kind: "Contract", added: "2 Dec", size: "1.2 MB" },
  { id: "d3", name: "Fuel receipt.jpg", kind: "Receipt", added: "13 Dec", size: "640 KB" },
  { id: "d4", name: "Palmline price list.pdf", kind: "Quotation", added: "26 Nov", size: "96 KB" },
];

export const sampleReports = [
  { id: "r1", name: "Monthly profit and loss", covers: "November 2026", made: "1 Dec" },
  { id: "r2", name: "Stock valuation", covers: "30 November 2026", made: "1 Dec" },
  { id: "r3", name: "Customer statement", covers: "Sample Canteen, November", made: "3 Dec" },
];
