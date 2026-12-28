import { cookies } from "next/headers";
import { BUSINESS_COOKIE, getAccount, requireIdentity } from "@/auth/session";
import { createDemo } from "@/modules/demo";
import { readJson, respond } from "../../respond";
import { z } from "zod";

/** Opens this person's demo shop, making it the first time. It is a business of its own, marked as a demo for good. */
export async function POST(request: Request) {
  return respond(async () => {
    await readJson(request, z.object({}));
    const { userId } = await requireIdentity();
    const { memberships } = await getAccount();
    const business = memberships.find((item) => item.business.isDemo)?.business ?? (await createDemo(userId));
    (await cookies()).set(BUSINESS_COOKIE, business.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31_536_000 });
    return { businessId: business.id, name: business.name };
  });
}
