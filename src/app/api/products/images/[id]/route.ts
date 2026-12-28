import { z } from "zod";
import { getCtx } from "@/auth/session";
import { withTenant } from "@/db/tenant";
import { errorBody } from "../../../respond";
import { readProductImage } from "@/modules/inventory";

/** A new picture gets a new id, so a browser may keep each one for good. Only for the person signed in, never a shared cache. */
export async function GET(_request: Request, { params }: RouteContext<"/api/products/images/[id]">) {
  try {
    const ctx = await getCtx();
    const id = z.uuid().safeParse((await params).id);
    const image = id.success ? await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => readProductImage({ ...ctx, tx }, id.data)) : null;
    if (!image) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(image.bytes), {
      headers: { "content-type": image.mimeType, "cache-control": "private, max-age=31536000, immutable", "content-security-policy": "default-src 'none'; sandbox" },
    });
  } catch (error) {
    return Response.json(errorBody(error), { status: 401 });
  }
}
