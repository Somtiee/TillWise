import type { NextRequest } from "next/server";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { runQuery } from "@/core/operations";
import { findQuery } from "@/modules/registry";
import { respond } from "../../respond";

/** GET /api/queries/business_summary?input={"from":"2026-12-01","to":"2026-12-31"} */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/queries/[name]">) {
  return respond(async () => {
    const ctx = await getCtx();
    let input: unknown;
    try {
      input = JSON.parse(request.nextUrl.searchParams.get("input") ?? "{}");
    } catch {
      throw new AppError("invalid", "input must be JSON");
    }
    return runQuery(ctx, findQuery((await params).name), input);
  });
}
