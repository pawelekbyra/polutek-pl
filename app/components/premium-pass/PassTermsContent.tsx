// patron zone (docs/architecture/patron-zone.md): the BODY of "Premium: key rules", a short summary of the Premium
// chapters of the Terms of Service (LegalDocs.tsx, chapters III-IV, which are binding). One source of the text for
// the standalone page (PassTermsPage) and for the legal sheet opened from inside the checkout (LegalSheet), so the legal
// wording exists once. No hooks and no data fetching: callers pass the translator, the language and the payments mode.
import type { ReactNode } from "react";
import type { Tx } from "@/lib/i18n/ui";
import type { Locale } from "@/lib/i18n/routing";
import { PATRON_PRICES } from "@/lib/modules/patron-zone/domain/config";
import { isVatExempt } from "@/lib/config/vat";
import { PATRON_SUPPORT_EMAIL, price, sellerLine, vatTermsNote } from "./pass-copy";

/** The summary's own title (the page h1 and the sheet title). */
export function passTermsTitle(tx: Tx): string {
  return tx("Premium: najważniejsze zasady", "Premium: key rules");
}

export function PassTermsContent({ tx, locale, demo, termsLink }: { tx: Tx; locale: Locale; demo: boolean; termsLink: ReactNode }) {
  return (
    <>
      <p className="text-[15px] leading-relaxed">
        {demo
          ? tx(
              "To jest pokaz sprzedaży Premium. Żadna umowa nie jest zawierana, a nic nie jest pobierane. Poniżej jest skrót zasad; wiążący jest Regulamin serwisu.",
              "This is a preview of how Premium is sold. No contract is made and nothing is charged. Below is a summary of the rules; the Terms of Service are binding.",
            )
          : tx(
              "To jest skrót zasad Premium. Wiążący jest Regulamin serwisu (rozdziały III i IV).",
              "This is a summary of the Premium rules. The Terms of Service are binding (chapters III and IV).",
            )}
      </p>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-[15px] leading-relaxed">
        <li>{tx("Strefa Premium to zamknięta część serwisu z filmami dla posiadaczy Premium.", "The Premium Zone is a closed part of the site with videos for Premium holders.")}</li>
        <li>{isVatExempt()
          ? tx("Dostęp na 30 dni kosztuje {0}, a dostęp na 3 miesiące {1} (ceny końcowe, sprzedawca jest zwolniony z VAT; w innych walutach ceny są pokazane w kasie). Każda kolejna wpłata przedłuża dostęp o 30 dni albo 3 miesiące; nic nie odnawia się samo.", "30-day access costs {0} and 3-month access {1} (final prices, the seller is exempt from VAT; prices in other currencies are shown at checkout). Each further payment extends your access by 30 days or 3 months; nothing renews by itself.", price(locale, PATRON_PRICES.ACCESS_30D.PLN), price(locale, PATRON_PRICES.ACCESS_LIFETIME.PLN))
          : tx("Dostęp na 30 dni kosztuje {0}, a dostęp na 3 miesiące {1} (ceny brutto; w innych walutach ceny są pokazane w kasie). Każda kolejna wpłata przedłuża dostęp o 30 dni albo 3 miesiące; nic nie odnawia się samo.", "30-day access costs {0} and 3-month access {1} (gross prices; prices in other currencies are shown at checkout). Each further payment extends your access by 30 days or 3 months; nothing renews by itself.", price(locale, PATRON_PRICES.ACCESS_30D.PLN), price(locale, PATRON_PRICES.ACCESS_LIFETIME.PLN))}</li>
        <li>{tx("To nie jest subskrypcja: nic nie odnawia się samo i nie ma czego anulować.", "This is not a subscription: nothing renews by itself and there is nothing to cancel.")}</li>
        <li>{tx("Dostęp otwiera się od razu po potwierdzeniu płatności, jeśli o to poprosisz. Możesz odstąpić od umowy w ciągu 14 dni bez podawania przyczyny; zapłacisz wtedy tylko za dni, w których Premium było aktywne, a resztę zwrócimy.", "Access opens right after the payment is confirmed, if you ask for it. You can withdraw from the contract within 14 days without giving a reason; you then pay only for the days on which Premium was active and we refund the rest.")}</li>
        <li>{tx("Reklamacje i zwroty: {0}.", "Complaints and refunds: {0}.", PATRON_SUPPORT_EMAIL)}</li>
      </ul>
      <p className="mt-4 text-[14px] text-[var(--chan-muted)]">{sellerLine(tx)} · {vatTermsNote(tx)} · {PATRON_SUPPORT_EMAIL}</p>
      <p className="mt-8">{termsLink}</p>
    </>
  );
}
