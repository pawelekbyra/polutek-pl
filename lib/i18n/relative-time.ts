import { formatDistance, intlFormatDistance } from "date-fns";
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

/** Replies are narrow on phones (two avatars deep): the short form ("2 mies. temu") leaves the room to the name. */
export function formatShortAge(date: Date, now: Date, language: Locale): string {
  return intlFormatDistance(utcWallClock(date), utcWallClock(now), { locale: language, style: "short", numeric: "always" });
}
