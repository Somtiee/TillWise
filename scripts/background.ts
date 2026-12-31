/** `pnpm background:run`: one round of scheduled checks for every business. A Sprite automation starts it. See docs/DEPLOYMENT.md. */
import { runEveryBusiness } from "@/background/run";
import { log } from "@/core/log";

const started = Date.now();
const totals = await runEveryBusiness();
log(totals.failed ? "error" : "info", "background round", { ...totals, ms: Date.now() - started });
// The automation shows a round with a failure as failed. Its next round tries those again.
process.exit(totals.failed ? 1 : 0);
