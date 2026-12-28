import { redirect } from "next/navigation";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";

export const dynamic = "force-dynamic";

export default async function Welcome() {
  const reason = await getCtx().then(
    () => null,
    (error: unknown) => {
      if (error instanceof AppError) return error.message;
      throw error;
    },
  );
  if (!reason) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-5">
      <h1 className="text-3xl font-semibold tracking-tight">TILLWISE</h1>
      <p className="text-muted">Sales, stock, money and paperwork for your business, in one place.</p>
      <p className="border-l-2 border-warn pl-3">{reason}.</p>
    </main>
  );
}
