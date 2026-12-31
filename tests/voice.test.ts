import { describe, expect, it, vi } from "vitest";
import { numberInWords, amountIn } from "@/agent/understand";
import { VOICE_TERMS, maySendVoice } from "@/agent/voice-terms";
import { voicePermission } from "@/agent/voice";

describe("voice words into numbers", () => {
  it("reads whole-money amounts in words", () => {
    expect(numberInWords("twelve thousand")).toBe("12000");
    expect(numberInWords("fifty thousand naira")).toBe("50000");
    expect(numberInWords("one hundred and twenty five")).toBe("125");
    expect(numberInWords("two million three hundred thousand")).toBe("2300000");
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
