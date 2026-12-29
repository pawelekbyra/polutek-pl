import { formatDistance } from "date-fns";
import type { Locale } from "@/lib/i18n/routing";
import { dateFnsLocale } from "@/lib/i18n/date-locale";

/**
 * date-fns counts on the local calendar and wall clock, so the server (UTC) and a browser elsewhere
 * can word the same two instants differently ("3 months ago" / "2 months ago"), which breaks
 * hydration (React error #418). This moves an instant so its local fields read as its UTC ones.
 */
function utcWallClock(value: Date): Date {
  return new Date(
    value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(),
    value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds(),
  );
}

/** "3 months ago", the same text in every time zone. */
export function formatAge(date: Date, now: Date, language: Locale): string {
  const formatted = formatDistance(utcWallClock(date), utcWallClock(now), {
    addSuffix: true,
    locale: dateFnsLocale(language),
  });
  return language === "pl" ? formatted.replace("około", "ok.") : formatted;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The largest unit that has fully passed. Elapsed time only, so no calendar and no time zone takes part. */
function elapsedUnit(seconds: number): [number, Intl.RelativeTimeFormatUnit] {
  const passed = Math.abs(seconds);
  if (passed < MINUTE) return [seconds, "second"];
  if (passed < HOUR) return [seconds / MINUTE, "minute"];
  if (passed < DAY) return [seconds / HOUR, "hour"];
  if (passed < 7 * DAY) return [seconds / DAY, "day"];
  if (passed < 30 * DAY) return [seconds / (7 * DAY), "week"];
  // Months are 30 days, as in formatDistance; capped so that days 360-364 do not read "12 months".
  if (passed < 365 * DAY) return [Math.sign(seconds) * Math.min(passed / (30 * DAY), 11), "month"];
  return [seconds / (365 * DAY), "year"];
}

/** Replies are narrow on phones (two avatars deep): the short form ("2 mies. temu") leaves the room to the name. */
export function formatShortAge(date: Date, now: Date, language: Locale): string {
  const [value, unit] = elapsedUnit((date.getTime() - now.getTime()) / 1000);
  return new Intl.RelativeTimeFormat(language, { style: "short", numeric: "always" }).format(Math.trunc(value), unit);
}
