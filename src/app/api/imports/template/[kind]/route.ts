import { toCsv } from "@/core/csv";
import { AppError } from "@/core/errors";
import { attachment } from "@/documents/inspect";
import { IMPORTS } from "@/imports/fields";
import { IMPORT_KINDS } from "@/imports/types";
import { getCtx } from "@/auth/session";
import { respond } from "../../../respond";

/** An empty spreadsheet with the right headings and one example row. */
export async function GET(_request: Request, { params }: RouteContext<"/api/imports/template/[kind]">) {
  let answer: Response | null = null;
  const failed = await respond(async () => {
    await getCtx();
    const wanted = (await params).kind;
    const kind = IMPORT_KINDS.find((name) => name === wanted);
    if (!kind) throw new AppError("not_found", "There is no such template");
    const { fields } = IMPORTS[kind];
    answer = new Response(toCsv([fields.map((field) => field.label), fields.map((field) => field.example)]), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": attachment(`tillwise-${kind.replace("_", "-")}-template.csv`) } });
  });
  return answer ?? failed;
}
