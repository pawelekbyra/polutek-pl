export const SUPPORTED_CURRENCIES = ["PLN", "EUR", "USD", "CHF", "GBP"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const MIN_PAYMENT_BY_CURRENCY: Record<SupportedCurrency, number> = {
  PLN: 10,
  EUR: 10,
  USD: 10,
  CHF: 10,
  GBP: 10, // Updated to 10 as per X1-FIX-003 owner decision
};

export const MAX_PAYMENT_BY_CURRENCY: Record<SupportedCurrency, number> = {
  PLN: 5000,
  EUR: 1000,
  USD: 1000,
  CHF: 1000,
  GBP: 1000,
};

function getConfiguredAdminEmail() {
  return process.env.ADMIN_EMAIL?.trim() || null;
}

export const ADMIN_EMAIL = getConfiguredAdminEmail() || "admin@example.local";

export const DISPLAY_EUR_TO_PLN_RATE = Number(process.env.DISPLAY_EUR_TO_PLN_RATE) || 4.3;

export const DISPLAY_USD_TO_PLN_RATE = (() => {
  const raw = process.env.DISPLAY_USD_TO_PLN_RATE;
  const parsed = Number(raw ?? 4.0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 4.0;
})();

/** Display-only CHF/GBP rates, same env names and defaults as fundraising.ts and admin-overview (minorToPln). */
function positiveRateFromEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
export const DISPLAY_CHF_TO_PLN_RATE = positiveRateFromEnv(process.env.DISPLAY_CHF_TO_PLN_RATE, 4.5);
export const DISPLAY_GBP_TO_PLN_RATE = positiveRateFromEnv(process.env.DISPLAY_GBP_TO_PLN_RATE, 4.9);

export const MAIN_CREATOR_NAME = process.env.MAIN_CREATOR_NAME || 'Configured Creator';
const configuredAppName = process.env.NEXT_PUBLIC_APP_NAME?.trim();
// Display brand string is "www.polutek.com" (2026-12-28, owner: polutek.com is the only domain; the site had not launched
// under the earlier ones). A leftover pawelperfect env override is normalized to it; a genuinely different name passes through.
export const APP_NAME = !configuredAppName || /^(www\.)?(pawelperfect\.(pl|com)|polutek\.com)$/i.test(configuredAppName)
  ? 'www.polutek.com'
  : configuredAppName;

/** The name shown as the page title (browser tab, search, social previews): the address in capitals, next to a blank tab icon (owner decision, 2026-12-29). */
export const SITE_TITLE = 'WWW.POLUTEK.COM';
