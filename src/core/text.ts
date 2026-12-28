export const sentence = (value: string) => (value.charAt(0).toUpperCase() + value.slice(1)).replaceAll("_", " ");

export const initials = (name: string) =>
  name.split(/[\s(]+/).filter((word) => /\p{L}/u.test(word[0] ?? "")).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("");
