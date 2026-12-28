/** What a business prints at the top of its own papers. */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { businesses, businessLogos } from "@/db/schema";
import type { TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { defineCommand, defineQuery } from "@/core/operations";
import { emptyToNull, nameInput } from "./shared";

const MAX_LOGO_BYTES = 300_000;
const LOGO_PATH = "/api/business/logo?v=";

export const businessDetails = defineQuery({
  name: "business_details",
  description: "The name, address, phone, email and tax number that this business prints on its papers.",
  input: z.object({}),
  minRole: "staff",
  async run(ctx) {
    const [row] = await ctx.tx
      .select({ name: businesses.name, address: businesses.address, phone: businesses.phone, email: businesses.email, taxNumber: businesses.taxNumber, logoUrl: businesses.logoUrl })
      .from(businesses)
      .where(eq(businesses.id, ctx.business.id));
    return row!;
  },
});

/** An empty box clears a detail, and one left out stays as it was. */
const detail = (max: number) => z.string().trim().max(max).optional();

export const updateBusinessDetails = defineCommand({
  name: "update_business_details",
  description: "Change the name, address, phone, email or tax number printed on invoices, receipts and reports.",
  input: z.object({
    name: nameInput.optional(),
    address: detail(300),
    phone: detail(40),
    email: z.union([z.literal(""), z.email("That email address does not look right").max(200)]).optional(),
    taxNumber: detail(60),
  }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: "Change the business details", sensitive: null };
  },
  async run(ctx, input) {
    const changes = emptyToNull(input);
    if (!Object.keys(changes).length) throw new AppError("invalid", "Nothing was changed");
    await ctx.tx.update(businesses).set(changes).where(eq(businesses.id, ctx.business.id));
    return { result: {}, audit: { action: "business.updated", entityType: "business", entityId: ctx.business.id, details: { changed: Object.keys(changes) } } };
  },
});

/** PNG and JPEG only, because those are what a PDF can hold. */
const logoType = (bytes: Buffer) =>
  bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "image/png" : bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "image/jpeg" : null;

export const setBusinessLogo = defineCommand({
  name: "set_business_logo",
  description: "Set or remove the logo printed on invoices, receipts and reports.",
  input: z.object({ image: z.base64().max(Math.ceil(MAX_LOGO_BYTES / 3) * 4, "Choose a smaller picture").nullable() }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: `${input.image ? "Set" : "Remove"} the business logo`, sensitive: null };
  },
  async run(ctx, { image }) {
    let logoUrl: string | null = null;
    if (image) {
      const bytes = Buffer.from(image, "base64");
      const mimeType = logoType(bytes);
      if (!mimeType) throw new AppError("invalid", "Use a PNG or JPEG picture");
      const [logo] = await ctx.tx.insert(businessLogos).values({ businessId: ctx.business.id, mimeType, bytes }).returning({ id: businessLogos.id });
      logoUrl = `${LOGO_PATH}${logo!.id}`;
    }
    await ctx.tx.update(businesses).set({ logoUrl }).where(eq(businesses.id, ctx.business.id));
    return { result: { logoUrl }, audit: { action: image ? "business.logo_set" : "business.logo_removed", entityType: "business", entityId: ctx.business.id, details: {} } };
  },
});

/** Not registered: a logo is bytes, served by /api/business/logo and drawn on PDFs. */
export async function currentLogo(ctx: TxCtx) {
  const [business] = await ctx.tx.select({ logoUrl: businesses.logoUrl }).from(businesses).where(eq(businesses.id, ctx.business.id));
  const id = business?.logoUrl?.startsWith(LOGO_PATH) ? z.uuid().safeParse(business.logoUrl.slice(LOGO_PATH.length)) : null;
  if (!id?.success) return null;
  const [logo] = await ctx.tx.select({ mimeType: businessLogos.mimeType, bytes: businessLogos.bytes }).from(businessLogos).where(eq(businessLogos.id, id.data));
  return logo ?? null;
}
