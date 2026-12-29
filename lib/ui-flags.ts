/**
 * Switches for finished UI that is hidden on purpose (owner decision 2026-10-14: the per-subscription bell is not needed yet; the header bell stays).
 * The backend stays in place (notification API and fan-out, PATCH /api/subscriptions, Subscription.notify);
 * flipping a flag shows the control again.
 */

/** The per-subscription notification bell (next to "Subscribe" and on the subscriptions page). */
export const SHOW_SUBSCRIPTION_BELL = false;

/** The notification bell with the unread counter next to the avatar in the top bar. */
export const SHOW_NOTIFICATION_BELL = true;

/**
 * The logo shown in the top bar: the blue POLUTEK wordmark with the orange play symbol in front (2026-11-02), the same wordmark
 * without the symbol, the older POLUTEK lockup with the play badge, or the original sunglasses mark.
 */
export type BrandLogoVariant = "wordmark-com" | "wordmark-blue-symbol" | "wordmark-blue-symbol-orbit" | "wordmark-blue" | "wordmark" | "glasses";

/**
 * Single switch for the header logo (one command: `npm run logo -- glasses|wordmark-blue|wordmark-blue-symbol`).
 * "wordmark-blue-symbol" = the play symbol (navy rounded rim, orange play, no arcs) + the blue lettering, one inline svg
 * (app/components/brand/PolutekWordmarkBlueSymbol.tsx, scripts/brand/generate-symbol.mjs), live since 2026-11-02 (owner chose
 * variant A, then removed the two orbit arcs); "wordmark-blue-symbol-orbit" = the same with the two arcs; "wordmark-blue" = the blue POLUTEK lettering, one path (app/components/brand/PolutekWordmarkBlue.tsx,
 * colour token --brand-ink = #01286a), live since 2026-11-02 on the owner's explicit order; "wordmark" = the older lockup with the
 * play badge (PolutekWordmark.tsx, frozen 2026-10-27); "glasses" = the sunglasses image (public/logo-glasses.svg).
 * All five stay in the code: "przywróć okularki" -> "glasses", "przywróć nowe logo" / "przywróć logo bez symbolu" ->
 * "wordmark-blue" (lettering only), "przywróć logo z symbolem" -> "wordmark-blue-symbol" (symbol without arcs),
 * "przywróć łuki" -> "wordmark-blue-symbol-orbit".
 * Live since 2026-12-18: "wordmark-com" (owner: POLUTEK.COM instead of the sunglasses; `npm run logo -- glasses` brings the glasses back).
 * Before that "glasses" since 2026-11-03 (owner: "przywróć okularki"; the symbol work was dropped, the other variants are archived here).
 * Live again since 2026-12-30: "glasses" (owner: "same okularki"; `npm run logo -- wordmark-com` brings POLUTEK.COM back).
 * The browser tab icon is blank (app/layout.tsx); home-screen icons and the manifest stay the glasses.
 */
export const BRAND_LOGO_VARIANT: BrandLogoVariant = "glasses";

/**
 * The hand-written premiere note next to the logo in the top bar ("PREMIERA: 01.01.2027."; app/components/TopbarPremiere.tsx).
 * One place for the date (ISO yyyy-mm-dd, shown as dd.mm.yyyy in every language); null hides the note.
 * Hidden since 2026-11-04 (owner): to bring it back set { date: "2027-01-01" }; component, CSS, font and tests stay.
 */
export type TopbarPremiereConfig = { date: string };
export const TOPBAR_PREMIERE: TopbarPremiereConfig | null = null;
