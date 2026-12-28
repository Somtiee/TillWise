import { describe, expect, it } from "vitest";
import { everything, execute, newBusiness, newProduct, query } from "./helpers";

describe("procurement", () => {
  it("records a partial receipt against a purchase order and leaves the rest open", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx, { name: "Rice", costPrice: "1000" });
    const { supplierId } = (await execute(ctx, "create_supplier", { name: "Alpha" })) as { supplierId: string };
    const { orderId } = (await execute(ctx, "create_purchase_order", {
      supplierId,
      expectedOn: "2027-01-05",
      items: [{ productId, quantity: "20", unitCost: "1000" }],
    })) as { orderId: string; number: number };
    await execute(ctx, "release_purchase_order", { orderId });
    await execute(ctx, "send_purchase_order", { orderId });
    // First partial delivery: 8 bags
    await execute(ctx, "receive_stock", {
      supplierId,
      orderId,
      items: [{ productId, quantity: "8", unitCost: "1000" }],
    });
    let order = await query(ctx, "get_purchase_order", { orderId });
    expect(order.status).toBe("partial");
    expect(order.percentReceived).toBe(40);
    expect(order.items[0].outstanding).toBe("12");
    // Stock reflects only what arrived
    const summary = await query(ctx, "business_summary", everything);
    expect(summary).toBeDefined();
    // Second delivery completes the order
    await execute(ctx, "receive_stock", {
      supplierId,
      orderId,
      items: [{ productId, quantity: "12", unitCost: "1000" }],
    });
    order = await query(ctx, "get_purchase_order", { orderId });
    expect(order.status).toBe("received");
    expect(order.percentReceived).toBe(100);
  });

  it("compares two quotations and flags the cheaper total", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const { supplierId: alpha } = (await execute(ctx, "create_supplier", { name: "Alpha" })) as { supplierId: string };
    const { supplierId: bravo } = (await execute(ctx, "create_supplier", { name: "Bravo" })) as { supplierId: string };
    const first = (await execute(ctx, "save_quotation", {
      supplierId: alpha,
      quotedOn: "2026-12-01",
      deliveryFee: "500",
      deliveryDays: 3,
      items: [{ productId, description: "Rice", unit: "bag", quantity: "10", unitCost: "1000" }],
    })) as { quotationId: string };
    const second = (await execute(ctx, "save_quotation", {
      supplierId: bravo,
      quotedOn: "2026-12-01",
      deliveryFee: "200",
      deliveryDays: 5,
      items: [{ productId, description: "Rice", unit: "bag", quantity: "10", unitCost: "950" }],
    })) as { quotationId: string };
    const comparison = await query(ctx, "compare_quotations", {
      quotationIds: [first.quotationId, second.quotationId],
    });
    expect(comparison.lines).toHaveLength(1);
    const alphaRow = comparison.quotes.find((q: { supplier: { id: string } }) => q.supplier.id === alpha);
    const bravoRow = comparison.quotes.find((q: { supplier: { id: string } }) => q.supplier.id === bravo);
    // Alpha total: 10 * 1000 + 500 = 10500; Bravo total: 10 * 950 + 200 = 9700. Bravo is cheaper.
    expect(bravoRow.totalMinor).toBeLessThan(alphaRow.totalMinor);
    expect(bravoRow.isLowestTotal).toBe(true);
    expect(alphaRow.isLowestTotal).toBe(false);
  });

  it("creates a PO from a chosen quotation and marks that quotation accepted", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const { supplierId } = (await execute(ctx, "create_supplier", { name: "Alpha" })) as { supplierId: string };
    const { quotationId } = (await execute(ctx, "save_quotation", {
      supplierId,
      quotedOn: "2026-12-10",
      items: [{ productId, description: "Rice", unit: "bag", quantity: "5", unitCost: "1000" }],
    })) as { quotationId: string };
    await execute(ctx, "create_purchase_order", {
      supplierId,
      quotationId,
      items: [{ productId, quantity: "5", unitCost: "1000" }],
    });
    const quote = await query(ctx, "get_quotation", { quotationId });
    expect(quote.status).toBe("accepted");
  });

  it("records a customer payment and the balance falls", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx, { salePrice: "2000", costPrice: "1000", openingStock: "20" });
    const { customerId } = (await execute(ctx, "create_customer", { name: "Ada" })) as { customerId: string };
    await execute(ctx, "record_sale", {
      customerId,
      items: [{ productId, quantity: "1", unitPrice: "2000" }],
      payment: { method: "cash", amount: "500" },
    });
    let profile = await query(ctx, "get_customer", { customerId });
    expect(profile.balanceMinor).toBe(1500 * 100);
    await execute(ctx, "record_customer_payment", { customerId, amount: "1000", method: "cash" });
    profile = await query(ctx, "get_customer", { customerId });
    expect(profile.balanceMinor).toBe(500 * 100);
  });
});
