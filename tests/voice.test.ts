import { beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/core/context";
import { withTenant } from "@/db/tenant";
import { runTurn } from "@/agent/turn";
import { voiceVocabulary } from "@/modules/voice-vocabulary";
import { addMember, everything, execute, newBusiness, newProduct, query } from "./helpers";
import { amountIn, numberInWords, withDigits } from "@/agent/understand";
import { VOICE_TERMS, maySendVoice } from "@/agent/voice-terms";
import { voicePermission } from "@/agent/voice";

describe("voice words into numbers", () => {
  it("reads whole-money amounts in words", () => {
    expect(numberInWords("twelve thousand")).toBe("12000");
    expect(numberInWords("fifty thousand naira")).toBe("50000");
    expect(numberInWords("one hundred and twenty five")).toBe("125");
    expect(numberInWords("two million three hundred thousand")).toBe("2300000");
  });
  it("does not guess a number that could mean two things", () => {
    expect(numberInWords("two three thousand")).toBeNull();
    expect(withDigits("I sold two three cartons")).toBe("I sold two three cartons");
    expect(withDigits("sold two and a half bags at eighteen thousand five hundred")).toBe("sold 2.5 bags at 18500");
  });
  it("leaves plain prose alone", () => {
    expect(numberInWords("hello there")).toBeNull();
    expect(numberInWords("")).toBeNull();
  });
  it("returns the first figure after a cue word", () => {
    expect(amountIn("I paid twelve thousand naira for fuel", "paid\\s+")).toBe("12000");
    expect(amountIn("sold three cartons at eighteen thousand each", "at\\s+")).toBe("18000");
    expect(amountIn("expense of 5k", "of\\s+")).toBe("5000");
  });
});

describe("voice permission", () => {
  const base = { id: "b", preferences: { voice: "off" as string | undefined }, isDemo: false } as const;
  it("needs the current terms", () => {
    expect(voicePermission({ ...base, preferences: { voice: VOICE_TERMS.id } } as any)).toBe("yes");
    expect(voicePermission({ ...base, preferences: { voice: "deepgram-0" } } as any)).toBe("off");
    expect(voicePermission({ ...base, preferences: { voice: undefined } } as any)).toBe("not_set");
    expect(voicePermission({ ...base, preferences: { voice: "off" } } as any)).toBe("off");
  });
  it("lets the demo shop in unless the owner turned it off", () => {
    expect(voicePermission({ ...base, isDemo: true, preferences: { voice: undefined } } as any)).toBe("yes");
    expect(voicePermission({ ...base, isDemo: true, preferences: { voice: "off" } } as any)).toBe("off");
  });
});

describe("voice terms", () => {
  it("reads consent against the current id", () => {
    expect(maySendVoice({ isDemo: false, preferences: { voice: VOICE_TERMS.id } } as any)).toBe(true);
    expect(maySendVoice({ isDemo: false, preferences: { voice: "off" } } as any)).toBe(false);
    expect(maySendVoice({ isDemo: true, preferences: { voice: undefined } } as any)).toBe(true);
  });
});

describe("what a spoken sentence is taken to mean", () => {
  /** Without a model, so the answer is the same every time. */
  async function say(ctx: Ctx, text: string) {
    const drafts: string[] = [];
    let words = "";
    for await (const event of runTurn(ctx, { text, withoutAi: true })) {
      if (event.type === "text") words += event.text;
      if (event.type === "approval") drafts.push(event.approval.summary);
    }
    return { words, drafts };
  }
  let shop: Ctx;
  beforeAll(async () => {
    shop = await newBusiness();
    await newProduct(shop, { name: "Rice 50kg", salePrice: "70000", costPrice: "60000", openingStock: "50" });
    await execute(shop, "create_customer", { name: "Bright Canteen" });
  });

  it.each([
    ["Sold two bags of rice to Bright Canteen, she will pay by transfer tomorrow", "₦140,000.00 on credit"],
    ["Sold 2 bags of rice to Bright Canteen, paid 50000 by transfer", "₦50,000.00 paid by transfer into Bank; ₦90,000.00 on credit"],
    ["I sold two bags of rice to Bright Canteen and they paid fifty thousand naira by transfer", "₦50,000.00 paid by transfer into Bank; ₦90,000.00 on credit"],
    ["I sold two bags of rice to Bright Canteen. The customer paid everything by transfer", "₦140,000.00 paid by transfer into Bank"],
    ["Bright Canteen paid five thousand naira cash", "Record ₦5,000.00 received from Bright Canteen by cash into Cash"],
  ])("drafts %j as it was said", async (text, expected) => {
    const { drafts } = await say(shop, text);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toContain(expected);
  });

  it.each([
    ["Sold two bags of rice", "How was it paid?"],
    ["Sold two bags of rice for 140,000 naira", "How was it paid?"],
    ["Sold two bags of rice to Bright Canteen, paid half in cash", "How much did they pay?"],
    ["Sold two bags of rice to Bright Canteen by transfer, balance later", "How much did they pay?"],
    ["Bright Canteen has not paid 5000", "I drafted nothing"],
  ])("asks instead of guessing when it hears %j", async (text, question) => {
    const { words, drafts } = await say(shop, text);
    expect(drafts).toEqual([]);
    expect(words).toContain(question);
  });

  it("records nothing until a person confirms", async () => {
    await say(shop, "Sold one bag of rice for cash");
    expect((await query(shop, "business_summary", everything)).salesCount).toBe(0);
  });
});

describe("words that help Deepgram hear", () => {
  const words = (ctx: Ctx) => withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => voiceVocabulary({ ...ctx, tx }));
  it("are this business's own names, with suppliers only for those who may see them", async () => {
    const [mine, other] = [await newBusiness(), await newBusiness("Other")];
    await newProduct(mine, { name: "Palm oil" });
    await execute(mine, "create_supplier", { name: "Northgate Grains" });
    await newProduct(other, { name: "Secret spice" });
    const owner = await words(mine);
    expect(owner.terms).toEqual(expect.arrayContaining(["Palm oil", "Northgate Grains"]));
    expect(owner.terms).not.toContain("Secret spice");
    expect((await words(await addMember(mine, "staff"))).terms).not.toContain("Northgate Grains");
  });
  it("are all named in the terms the owner agrees to", () => {
    for (const kind of ["products", "customers", "expense categories", "suppliers"]) expect(VOICE_TERMS.points.join(" ")).toContain(kind);
  });
});
