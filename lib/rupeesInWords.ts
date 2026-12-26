const ONES = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** Whole number in words with Indian grouping (thousand, lakh, crore). Empty for 0. */
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
  const [size, name] =
    n >= 1e7 ? [1e7, "crore"] : n >= 1e5 ? [1e5, "lakh"] : n >= 1000 ? [1000, "thousand"] : [100, "hundred"];
  return `${words(Math.floor(n / size))} ${name} ${words(n % size)}`.trim();
}

/**
 * A typed amount in words, e.g. "1250000" → "Twelve lakh fifty thousand rupees".
 * Null when empty, invalid, negative or too large to be exact.
 */
export function rupeesInWords(raw: string): string | null {
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(value) || value < 0) return null;
  const totalPaise = Math.round(value * 100);
  if (!Number.isSafeInteger(totalPaise)) return null;
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const parts: string[] = [];
  if (rupees > 0 || paise === 0) parts.push(`${words(rupees) || "zero"} ${rupees === 1 ? "rupee" : "rupees"}`);
  if (paise > 0) parts.push(`${words(paise)} paise`);
  const text = parts.join(" and ");
  return text[0].toUpperCase() + text.slice(1);
}

/** Adds Indian digit grouping to a typed number: "1234567.5" → "12,34,567.5". Other text is unchanged. */
export function withIndianCommas(raw: string): string {
  if (!/^\d*\.?\d*$/.test(raw)) return raw;
  const [whole, ...decimals] = raw.split(".");
  return [whole.replace(/(\d)(?=(\d\d)+\d$)/g, "$1,"), ...decimals].join(".");
}

/** Caret position just after the first `count` characters of `text`, not counting commas. */
export function caretAfter(text: string, count: number): number {
  let position = 0;
  for (let seen = 0; position < text.length && seen < count; position++) {
    if (text[position] !== ",") seen++;
  }
  return position;
}
