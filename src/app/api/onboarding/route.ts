/**
 * Creates the user's first business and signs the cookie that pins them to it. The user id comes
 * from the session (never the request), so a user who already belongs to a business cannot create
 * a second one through this endpoint by sending someone else's id.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { BUSINESS_COOKIE, requireIdentity } from "@/auth/session";
import { isCategory } from "@/core/business-categories";
import { countryOf, isCurrency } from "@/core/countries";
import { AppError } from "@/core/errors";
import { businessesOf, createBusiness } from "@/modules/business";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Schema = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.string().refine(isCategory, "Pick one of the categories."),
  country: z.string().length(2),
  currency: z.string().refine(isCurrency, "Pick a supported currency."),
  address: z.string().trim().max(400).optional(),
  preferences: z
    .object({
      recordLowStock: z.boolean().default(true),
      approvalMinor: z.number().int().min(0).max(1_000_000_00),
    })
    .default({ recordLowStock: true, approvalMinor: 2_000_000 }),
});

export async function POST(request: NextRequest) {
  try {
    const { userId } = await requireIdentity();
    // A demo shop is not a business of their own: someone who looked around first can still set theirs up.
    if ((await businessesOf(userId)).some(({ business }) => !business.isDemo)) {
      throw new AppError("conflict", "You already have a business set up.");
    }
    const body = await request.json().catch(() => null);
    const parsed = Schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: "invalid", message: parsed.error.issues[0]?.message ?? "Invalid input" } }, { status: 400 });
    }
    const country = countryOf(parsed.data.country);
    const timezone = country?.timezone ?? "UTC";
    const business = await createBusiness(userId, {
      name: parsed.data.name,
      category: parsed.data.category,
      country: parsed.data.country,
      currency: parsed.data.currency,
      timezone,
      address: parsed.data.address || null,
      preferences: parsed.data.preferences,
      expenseApprovalMinor: parsed.data.preferences.approvalMinor,
    });
    const response = NextResponse.json({ businessId: business.id });
    response.cookies.set(BUSINESS_COOKIE, business.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return response;
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: statusFor(error.code) });
    }
    throw error;
  }
}

function statusFor(code: string): number {
  switch (code) {
    case "unauthenticated":
      return 401;
    case "onboarding_required":
      return 409;
    case "conflict":
      return 409;
    case "invalid":
      return 400;
    default:
      return 500;
  }
}
