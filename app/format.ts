const CURRENCY_SYMBOL: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  CAD: "CA$",
  AUD: "A$",
};

/** Default console timezone. Kuwait is UTC+3 year-round (no DST). */
export const DEFAULT_TIMEZONE = "Asia/Kuwait";

function toDate(value: string | Date | null | undefined): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatInteger(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(Math.round(value));
  return `${sign}${String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

export function formatMoneyAmount(cents: number, currency = "USD"): string {
  const amount = formatInteger(cents / 100);
  const symbol = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  return `${symbol}${amount}`;
}

function stampParts(date: Date, timeZone: string): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  }).formatToParts(date);
}

function part(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string {
  return parts.find((entry) => entry.type === type)?.value ?? "";
}

/**
 * Formats an instant for display. Values are stored in UTC; `timeZone` only
 * affects how they are shown. Defaults to Asia/Kuwait (GMT+3).
 */
export function formatUtcStamp(
  value: string | Date | null | undefined,
  empty = "—",
  timeZone = DEFAULT_TIMEZONE,
): string {
  const date = toDate(value);
  if (!date) return empty;
  let zone = timeZone || DEFAULT_TIMEZONE;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = stampParts(date, zone);
  } catch {
    zone = DEFAULT_TIMEZONE;
    parts = stampParts(date, zone);
  }
  const hourRaw = part(parts, "hour");
  const hour = (hourRaw === "24" ? "00" : hourRaw).padStart(2, "0");
  const minute = part(parts, "minute").padStart(2, "0");
  const offset =
    zone === "UTC" || zone === "Etc/UTC" ? "UTC" : part(parts, "timeZoneName") || "GMT+3";
  return `${part(parts, "month")} ${part(parts, "day")}, ${part(parts, "year")}, ${hour}:${minute} ${offset}`;
}
