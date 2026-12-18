// patron zone (docs/architecture/patron-zone.md): the offer page /premium, /en/premium,
// /<lang>/premium: "become a patron of the project and get into the patron zone". Rendered per viewer (404 when the
// patron zone is invisible to them), never indexed.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Navbar from "@/app/components/Navbar";
import Footer from "@/app/components/Footer";
import { auth } from "@/lib/auth/server";
import { toAuthSessionSnapshot } from "@/lib/auth/session-snapshot";
import { AuthSessionSeedProvider } from "@/lib/auth/react";
import { getActorFromAuth } from "@/lib/api/auth";
import { createAppContext } from "@/lib/modules/shared/app-context";
import {
  buildPremiumPassOffer,
  getPremiumPassStatus,
  listPremiumPassVideos,
  notePassFunnelEvent,
  patronCurrencyForLanguage,
  premiumPassFor,
  resolvePremiumPayments,
  toPremiumPaymentsDto,
  type PassStatusDto,
} from "@/lib/modules/patron-zone";
import { VideoContentService } from "@/lib/modules/video/infrastructure/video-content.service";
import type { PublicVideoDTO } from "@/app/types/video";
import { getServerTx } from "@/lib/i18n/server-tx";
import { resolvePageLocale } from "@/lib/i18n/page-locale";
import { getVideoDisplayTitle } from "@/lib/video-title-overrides";
import { SITE_TITLE } from "@/lib/constants";
import { DemoRibbon } from "./DemoRibbon";
import { LockIcon, ShieldIcon } from "./PassIcons";
import { PassOfferActions, PassOfferDemoControls } from "./PassOfferActions";
import { PATRON_SUPPORT_EMAIL, passDate, price, productName, vatLine } from "./pass-copy";
import styles from "./premium-pass.module.css";

export type PassOfferPageProps = { params: Promise<{ locale: string }> };

export async function passOfferMetadata(props: PassOfferPageProps): Promise<Metadata> {
  const { locale: raw } = await props.params;
  const tx = await getServerTx((await resolvePageLocale(raw)) ?? "pl");
  return { title: `${tx("Kup Premium", "Get Premium")} · ${SITE_TITLE}`, robots: { index: false, follow: false } };
}

export default async function PassOfferPage({ params }: PassOfferPageProps) {
  const { locale: raw } = await params;
  const locale = await resolvePageLocale(raw);
  if (!locale) notFound();
  const actor = await getActorFromAuth();
  const config = premiumPassFor(actor);
  if (!config) notFound();

  const tx = await getServerTx(locale);
  const session = await auth();
  const ctx = createAppContext({ actor });
  const now = ctx.now();
  const rows = await listPremiumPassVideos(ctx, config, now);
  const videos = (await Promise.all(rows.map((row) => VideoContentService.getPublicVideoByIdOrSlug(row.id).catch(() => null)))).filter(
    (video): video is PublicVideoDTO => video !== null,
  );
  const status = session.userId ? await getPremiumPassStatus(ctx) : null;
  const pass: PassStatusDto = status?.ok ? status.data.pass : { state: "none" };
  const payments = toPremiumPaymentsDto(resolvePremiumPayments());
  const offer = status?.ok ? status.data.offer : buildPremiumPassOffer({ signedIn: false, premiumCount: rows.length, payments });
  const demo = payments.mode === "demo";
  const currency = patronCurrencyForLanguage(locale);
  const testMode = payments.mode === "stripe" && payments.available && payments.stripeMode === "test";
  await notePassFunnelEvent(ctx, "offer_view");
  const firstSlug = rows[0]?.slug ?? null;

  return (
    <AuthSessionSeedProvider snapshot={toAuthSessionSnapshot(session)}>
      <div className={`public-visual-shell min-h-screen bg-[var(--chan-nav)] font-sans text-[var(--chan-ink)] ${styles.pass}`}>
        {demo && <DemoRibbon />}
        <Navbar />
        <main id="main" tabIndex={-1} className="focus:outline-none">
          <section className={styles.heroBand} aria-labelledby="pass-title">
            <div className={styles.heroInner}>
              <div className={styles.eyebrow}>
                {tx("Strefa Premium", "Premium Zone")}
                {demo && ` · ${tx("tryb demo", "demo mode")}`}
                {testMode && ` · ${tx("tryb testowy", "test mode")}`}
              </div>
              <h1 id="pass-title" className={styles.heroTitle}>{tx("Kup Premium i uzyskaj dostęp do Strefy Premium", "Get Premium and access the Premium Zone")}</h1>
              <p className={styles.heroLead}>
                {tx(
                  "Wesprzyj projekt i wejdź do Strefy Premium: materiały, których nie ma nigdzie indziej. Wybierz dostęp na 30 dni albo na 3 miesiące. Bez subskrypcji.",
                  "Support the project and enter the Premium Zone: material you won't find anywhere else. Choose 30-day or 3-month access. No subscription.",
                )}
              </p>
              {videos.length > 0 && (
                <ul className={styles.inside} aria-label={tx("Filmy w Strefie Premium", "Videos in the Premium Zone")}>
                  {videos.map((video) => (
                    <li key={video.id}>
                      <div className={styles.art}>
                        {video.thumbnailUrl && <img src={video.thumbnailUrl} alt="" loading="lazy" />}
                        <span className={`${styles.badge} ${styles.thumbBadge}`}><LockIcon />PREMIUM</span>
                        {video.duration && <span className={styles.dur}>{video.duration}</span>}
                      </div>
                      <div className={styles.cap}>{getVideoDisplayTitle(video, locale)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <div className={styles.body}>
            <div>
              {pass.state !== "none" && (
                <p className={styles.status} role="status">
                  {pass.state === "active" && pass.expiresAt
                    ? tx("Strefa Premium otwarta do {0}. Kolejna wpłata przedłuży dostęp.", "Premium Zone open until {0}. Another payment extends your access.", passDate(locale, pass.expiresAt, true))
                    : pass.expiresAt
                        ? tx("Twój dostęp do Strefy Premium wygasł {0}.", "Your Premium Zone access expired on {0}.", passDate(locale, pass.expiresAt))
                        : null}
                </p>
              )}
              <div className={styles.cards}>
                {offer.products.map((product) => (
                  <article key={product.id} className={`${styles.priceCard} ${product.bestValue ? styles.priceCardBest : ""}`} aria-labelledby={`pass-${product.id}`}>
                    {product.bestValue && <span className={styles.bestValue}>{tx("Bestseller", "Bestseller")}</span>}
                    <h2 id={`pass-${product.id}`} className={styles.kicker}>{productName(tx, product.id)}</h2>
                    <div className={styles.price}>
                      <b>{price(locale, product.prices[currency], currency)}</b>
                      <span>{tx("jednorazowo", "one-time")}</span>
                    </div>
                    <div className={styles.muted}>{vatLine(tx)}</div>
                    <ul className={styles.perks}>
                      <li>{tx("Wszystkie filmy Strefy Premium ({0})", "All Premium Zone videos ({0})", offer.premiumCount)}</li>
                      <li>{product.months !== null ? tx("Dostęp od razu, na {0} miesiące", "Instant access for {0} months", product.months) : tx("Dostęp od razu, na {0} dni", "Instant access for {0} days", product.days ?? 30)}</li>
                      <li>{tx("Kolejna wpłata przedłuża dostęp, nic nie odnawia się samo", "Another payment extends your access, nothing renews by itself")}</li>
                      <li>{tx("Na każdym urządzeniu po zalogowaniu", "On every device you sign in on")}</li>
                    </ul>
                    <PassOfferActions offer={offer} productId={product.id} firstSlug={firstSlug} />
                  </article>
                ))}
              </div>
              <p className={styles.secure}>
                <ShieldIcon />
                {demo
                  ? tx("Płatność obsługuje operator płatności (w demo: symulacja, nic nie zostanie pobrane)", "Payments are handled by a payment provider (in the demo: simulated, nothing is charged)")
                  : tx("Płatność obsługuje Stripe. Nie widzimy ani nie przechowujemy danych Twojej karty.", "Payments are handled by Stripe. We never see or store your card details.")}
              </p>
            </div>

            <section className={styles.faq} aria-labelledby="pass-faq">
              <h2 id="pass-faq">{tx("Najczęstsze pytania", "Frequently asked questions")}</h2>
              <details open>
                <summary>{tx("Czy to subskrypcja?", "Is this a subscription?")}</summary>
                <p>{tx("Nie. Każda wpłata to jednorazowa opłata: dostęp na 30 dni kończy się po 30 dniach, a dostęp na 3 miesiące po 3 miesiącach. Nic nie pobierzemy ponownie i nie ma czego anulować.", "No. Every payment is a one-time payment: 30-day access ends after 30 days, 3-month access after 3 months. Nothing is charged again and there is nothing to cancel.")}</p>
              </details>
              <details>
                <summary>{tx("Czym różnią się dwa dostępy?", "What is the difference between the two options?")}</summary>
                <p>{tx("Oba dostępy możesz przedłużać kolejnymi wpłatami: każda wpłata dodaje 30 dni albo 3 miesiące do końca trwającego dostępu.", "You can extend either access with further payments: each payment adds 30 days or 3 months to the end of your current access.")}</p>
              </details>
              <details>
                <summary>{tx("Od kiedy liczy się czas?", "When does the time start?")}</summary>
                <p>{tx("Od chwili, gdy płatność zostanie potwierdzona. Jeśli dostęp na 30 dni trwa, kolejna wpłata dodaje 30 dni do jego końca. Datę końca widzisz w potwierdzeniu i w „Moje konto”.", "From the moment the payment is confirmed. If your 30-day access is still running, another payment adds 30 days to its end. You see the end date in the confirmation and in “My account”.")}</p>
              </details>
              <details>
                <summary>{tx("Czy mogę odstąpić od umowy?", "Can I withdraw from the contract?")}</summary>
                <p>{tx("Tak, w ciągu 14 dni od zakupu, bez podawania przyczyny. Ponieważ prosisz o dostęp od razu, zapłacisz tylko za dni, w których Premium było aktywne, a resztę zwrócimy.", "Yes, within 14 days of purchase, without giving a reason. Because you ask for access right away, you pay only for the days on which Premium was active and we refund the rest.")}</p>
              </details>
              <details>
                <summary>{tx("Kontakt", "Contact")}</summary>
                <p>{PATRON_SUPPORT_EMAIL}</p>
              </details>
            </section>
          </div>
        </main>
        <Footer />
        {session.userId && demo && <PassOfferDemoControls />}
      </div>
    </AuthSessionSeedProvider>
  );
}
