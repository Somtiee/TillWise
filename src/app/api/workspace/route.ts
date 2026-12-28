import { cookies } from "next/headers";
import { z } from "zod";
import { BUSINESS_COOKIE, getAccount } from "@/auth/session";
import { AppError } from "@/core/errors";
import { readJson, respond } from "../respond";

/** Switches the business this browser works in. */
export async function POST(request: Request) {
  return respond(async () => {
    const { memberships } = await getAccount();
    const { businessId } = await readJson(request, z.object({ businessId: z.uuid() }));
    const chosen = memberships.find(({ business }) => business.id === businessId);
    if (!chosen) throw new AppError("not_found", "Business not found");
    (await cookies()).set(BUSINESS_COOKIE, businessId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 31_536_000,
    });
    return { businessId, name: chosen.business.name };
  });
}
