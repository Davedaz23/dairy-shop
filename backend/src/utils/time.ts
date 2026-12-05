export const BUSINESS_TZ = "Africa/Addis_Ababa";

/** Returns YYYY-MM-DD in Ethiopia local time (UTC+3). */
export function addisDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Converts inclusive YYYY-MM-DD Addis Ababa dates into UTC bounds [gte, lt). */
export function addisRangeToUtc(fromDate: string, toDate: string): { gte: Date; lt: Date } {
  const start = new Date(`${fromDate}T00:00:00.000+03:00`);
  const end = new Date(`${toDate}T00:00:00.000+03:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { gte: start, lt: end };
}

export function formatAddisDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TZ,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
