const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

const normalise = (value: string) => {
  const plain = value.replace(/,/g, "");
  return plain.includes(".") ? plain.replace(/\.?0+$/, "") : plain;
};

/**
 * Deterministic check on the copilot's answers: returns every currency amount that does not appear
 * in the tool results or user messages it was working from. The UI flags these as unverified.
 */
export function findUngroundedAmounts(answer: string, sources: string[], currency: string): string[] {
  const known = new Set(sources.flatMap((source) => source.match(NUMBER) ?? []).map(normalise));
  const symbol = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" })
    .formatToParts(0)
    .find((part) => part.type === "currency")!.value;
  const marker = [symbol, currency].map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const amounts = answer.match(new RegExp(`(?:${marker})\\s*${NUMBER.source}|${NUMBER.source}\\s*(?:${marker})`, "g")) ?? [];
  return [...new Set(amounts)].filter((amount) => !known.has(normalise(amount.match(NUMBER)![0])));
}
