import { cookies } from "next/headers";
import { z } from "zod";
import { BUSINESS_COOKIE, requireIdentity } from "@/auth/session";
import { openDemoShop } from "@/demo/open";
import { readJson, respond } from "../../respond";

/** Opens this person's demo shop, making it the first time or when they ask for a fresh one. */
export async function POST(request: Request) {
  return respond(async () => {
    const { fresh } = await readJson(request, z.object({ fresh: z.boolean().default(false) }));
    const { userId } = await requireIdentity();
    const business = await openDemoShop(userId, fresh);
    (await cookies()).set(BUSINESS_COOKIE, business.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31_536_000 });
    return { businessId: business.id, name: business.name };
  });
}
