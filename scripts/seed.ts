/** Fills an empty local database with the demo shop, and a second business with no records for the first-day screens. */
import { upsertUser } from "@/auth/session";
import { businessesOf, createBusiness } from "@/modules/business";
import { createDemo } from "@/modules/demo";

const email = process.env.DEV_USER_EMAIL;
if (!email) throw new Error("Set DEV_USER_EMAIL (see .env.example)");
const userId = await upsertUser({ workosUserId: `dev:${email}`, email, name: "Demo Owner" });
if ((await businessesOf(userId)).length > 0) {
  console.log("Already seeded.");
  process.exit(0);
}
const { name } = await createDemo(userId);
await createBusiness(userId, { name: "Kora Kitchen (empty)", category: "restaurant", country: "GH", currency: "GHS", timezone: "Africa/Accra" });
console.log(`Seeded ${name}.`);
process.exit(0);
