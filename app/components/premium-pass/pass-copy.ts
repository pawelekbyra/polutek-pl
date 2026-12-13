// patron zone (docs/architecture/patron-zone.md): shared labels and formatting of the patron-zone UI.
import type { Tx } from "@/lib/i18n/ui";
import { intlLocale } from "@/lib/i18n/ui";
import type { Locale } from "@/lib/i18n/routing";
import { formatPassPrice } from "@/lib/modules/patron-zone/domain/offer";
import { getSellerRegistry, isSellerComplete, SELLER_NAME } from "@/lib/modules/patron-zone/domain/seller";
import { isVatExempt } from "@/lib/config/vat";
import { describeTipMethod } from "../support/tip-flow-config";

// The seller name lives in ONE place: lib/legal/seller.ts (re-exported here for the checkout copy).
export { SELLER_NAME };

/**
 * The seller shown on the seller card of the checkout (steps 1-3), in the terms and on the receipt. The name is SELLER_NAME
 * and the registered office SELLER_ADDRESS (constants); NIP and KRS come from build-time variables (NEXT_PUBLIC_SELLER_*,
 * validated in lib/legal/seller.ts) and stay null until the owner supplies them (the card then shows
 * no such line). The data are edited only in seller.ts.
 */
export const PATRON_SELLER: { name: string; nip: string | null; krs: string | null; address: string } = {
  name: SELLER_NAME,
  ...getSellerRegistry(),
};

/** The seller shown in the terms and the receipt: with the "(demo data)" suffix while NIP or KRS is still missing. */
export function sellerName(tx: Tx): string {
  return isSellerComplete(PATRON_SELLER) ? PATRON_SELLER.name : tx("{0} (dane demo)", "{0} (demo data)", PATRON_SELLER.name);
}

/** The one contact address of the patron zone (owner decision 2026-10-21; address unified with LEGAL_CONTACT_EMAIL; polutek.com since 2026-12-13, the mail there works only once the domain is bought). */
export const PATRON_SUPPORT_EMAIL = "support@polutek.com";

export function sellerLine(tx: Tx): string {
  return tx("Sprzedawca: {0}", "Seller: {0}", sellerName(tx));
}

/*
 * VAT wording (lib/config/vat.ts, `VAT_STATUS`). DO UZGODNIENIA z właścicielem/księgowym: sformułowania dla konsumenta w trybie
 * "exempt" (sprzedawca zwolniony podmiotowo z VAT). Podstawa prawna zwolnienia (art. 113 ustawy o VAT) ma być tylko na fakturze,
 * nie w interfejsie. Tryb "active" zachowuje dotychczasowe teksty ("zawiera VAT", ceny brutto). Kwoty płatności są takie same w obu trybach.
 */

/** The short VAT note under the total and on the offer cards. */
export function vatLine(tx: Tx): string {
  return isVatExempt() ? tx("sprzedawca zwolniony z VAT", "seller exempt from VAT") : tx("zawiera VAT", "includes VAT");
}

/** The VAT note in the terms footer (longer than `vatLine`, a full statement). */
export function vatTermsNote(tx: Tx): string {
  return isVatExempt() ? tx("Cena końcowa; sprzedawca jest zwolniony z VAT", "Final price; the seller is exempt from VAT") : tx("zawiera VAT", "includes VAT");
}

/** The label of the total in the order summary. */
export function totalLabel(tx: Tx): string {
  return isVatExempt() ? tx("Razem do zapłaty", "Total to pay") : tx("Razem do zapłaty (brutto)", "Total to pay (incl. VAT)");
}

/** The word after the amount on the receipt ("brutto" while VAT is active; nothing when the seller is exempt: the price is just final). */
export function receiptPriceSuffix(tx: Tx): string {
  return isVatExempt() ? "" : tx("brutto", "gross");
}

/** Stripe method ids and the demo ids share one label (the tip gateway's own tile copy). */
export function methodLabel(tx: Tx, method: string): string {
  return describeTipMethod(method, tx).title;
}

export function price(language: Locale, minor: number, currency: string = "PLN"): string {
  return formatPassPrice(minor, intlLocale(language), currency);
}

export function productName(tx: Tx, id: string): string {
  // ACCESS_LIFETIME is the historical id of the second plan; since 2026-11-03 it is a 3-calendar-month access (PLAN_DURATIONS), not an unlimited one.
  return id === "ACCESS_LIFETIME" ? tx("Dostęp na 3 miesiące", "3 months access") : tx("Dostęp na 30 dni", "30-day access");
}

export function productNote(tx: Tx, product: { days: number | null; months: number | null }): string {
  return product.months !== null ? tx("jednorazowo, {0} miesiące", "one-time, {0} months", product.months) : tx("jednorazowo, {0} dni", "one-time, {0} days", product.days ?? 30);
}

/** Dates in the site's time zone, so the server and the browser print the same text. */
export function passDate(language: Locale, iso: string, withTime = false): string {
  return new Intl.DateTimeFormat(intlLocale(language), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Europe/Warsaw",
  }).format(new Date(iso));
}

/** One random id per checkout attempt (idempotency on the server). */
export function newRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
