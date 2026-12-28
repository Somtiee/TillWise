import { getCtx } from "@/auth/session";
import { withTenant } from "@/db/tenant";
import { currentLogo } from "@/modules/profile";
import { errorBody } from "../../respond";

/** The signed-in business's own logo. The address changes with each new picture, so a browser may keep it. */
export async function GET() {
  try {
    const ctx = await getCtx();
    const logo = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => currentLogo({ ...ctx, tx }));
    if (!logo) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(logo.bytes), { headers: { "content-type": logo.mimeType, "cache-control": "private, max-age=31536000, immutable", vary: "cookie", "content-security-policy": "default-src 'none'; sandbox" } });
  } catch (error) {
    return Response.json(errorBody(error), { status: 401 });
  }
}
