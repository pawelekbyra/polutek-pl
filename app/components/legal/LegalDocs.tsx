import React from 'react';
import { formatLegalDateEn, formatLegalDatePl } from '@/lib/legal/version';
import { TECHNICAL_DATA_RETENTION_DAYS } from '@/lib/modules/privacy/domain/retention';
import { TELEMETRY_AGGREGATE_RETENTION_MONTHS, TELEMETRY_RAW_RETENTION_DAYS } from '@/lib/telemetry/retention';

/** Derived from LEGAL_DOCUMENTS_VERSION (lib/legal/version.ts): change the date there. */
export const LEGAL_EFFECTIVE_DATE = `Obowiązuje od ${formatLegalDatePl()} r.`;
export const LEGAL_EFFECTIVE_DATE_EN = `Effective as of ${formatLegalDateEn()}.`;

/**
 * The service is owned by Paweł Perfect Inc., ul. Złota 7/28, 00-019 Warszawa (see § 1 of the Terms; the same entity and
 * office as the Premium seller, SELLER_NAME/SELLER_ADDRESS in lib/modules/patron-zone/domain/seller.ts, a test checks).
 * Every legal document (Terms and Privacy Policy, PL and EN) names the same owner and this one contact address.
 *
 * NIP 0000000000 and REGON 000000000 below are the owner's explicit decision (2026-12-07) for the TEXT of the legal
 * documents only. They are NOT the seller registry numbers: those still come only from NEXT_PUBLIC_SELLER_* (seller.ts),
 * and while they are missing LIVE Premium sales stay closed (SELLER_INCOMPLETE). Do not copy these zeros anywhere else.
 */
export const LEGAL_CONTACT_EMAIL = 'support@pawelperfect.com';
const LEGAL_DOCS_NIP = '0000000000';
const LEGAL_DOCS_REGON = '000000000';

export function LegalSection({ nr, title, children }: { nr: string; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-baseline gap-3 text-lg font-black uppercase tracking-tight text-[var(--chan-ink)]">
        <span className="text-primary tabular-nums">{nr}.</span>
        {title}
      </h2>
      <div className="space-y-3 text-[15px] leading-[1.7] text-[var(--chan-body)]">{children}</div>
    </section>
  );
}

/** A chapter of the Terms ("I. Postanowienia ogólne"): groups numbered paragraphs (§). */
function TermsChapter({ nr, title, children }: { nr: string; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-8">
      <h2 className="flex items-baseline gap-3 border-b border-[var(--chan-ink)]/10 pb-2 text-lg font-black uppercase tracking-tight text-[var(--chan-ink)]">
        <span className="text-primary tabular-nums">{nr}.</span>
        {title}
      </h2>
      {children}
    </div>
  );
}

/** One paragraph of the Terms ("§ 1. Kto prowadzi Serwis"). */
function TermsParagraph({ nr, title, children }: { nr: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-baseline gap-2 text-base font-black tracking-tight text-[var(--chan-ink)]">
        <span className="text-primary tabular-nums">§&nbsp;{nr}.</span>
        {title}
      </h3>
      <div className="space-y-3 text-[15px] leading-[1.7] text-[var(--chan-body)]">{children}</div>
    </section>
  );
}

const OL = 'list-decimal space-y-2 pl-5';
const SUB_UL = 'mt-2 list-disc space-y-1 pl-5';
const SUB_OL = 'mt-2 list-[lower-alpha] space-y-1 pl-5';

function ContactLink() {
  return (
    <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="underline hover:text-primary">
      {LEGAL_CONTACT_EMAIL}
    </a>
  );
}

function SiteLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="underline hover:text-primary">
      {children}
    </a>
  );
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline hover:text-primary">
      {children}
    </a>
  );
}

/** The provider's identification block (§ 1 of the Terms, section 1 of the Privacy Policy). */
function ProviderBlock({ registry }: { registry: string }) {
  return (
    <span className="my-2 block border-l-2 border-[var(--chan-ink)]/15 pl-3 text-[var(--chan-ink)]">
      <strong>Paweł Perfect Inc.</strong>
      <br />
      ul. Złota 7/28, 00-019 Warszawa
      <br />
      {registry}
      <br />
      e-mail: <ContactLink />
    </span>
  );
}

function CookieName({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-[var(--chan-ink)]/5 px-1 text-[13px]">{children}</code>;
}

/** Full Terms of Service body (no page chrome), shared by the /regulamin page and the legal sheet. */
export function RegulaminContent() {
  return (
    <div className="space-y-14">
      <TermsChapter nr="I" title="Postanowienia ogólne">
        <TermsParagraph nr={1} title="Kto prowadzi Serwis">
          <ol className={OL}>
            <li>
              Serwis internetowy WWW.PAWELPERFECT.COM (dalej: „Serwis”) prowadzi:
              <ProviderBlock registry={`NIP ${LEGAL_DOCS_NIP} · REGON ${LEGAL_DOCS_REGON}`} />
              (dalej: „Usługodawca”).
            </li>
            <li>Usługodawca jest także sprzedawcą Premium.</li>
            <li>
              We wszystkich sprawach – pytania, reklamacje, odstąpienie od umowy, zgłoszenia treści, odwołania – można
              pisać na <ContactLink /> albo pocztą na adres z ust. 1. Ten adres e-mail jest też punktem kontaktowym dla
              użytkowników i organów (art. 11 i 12 DSA). Kontakt jest możliwy po polsku i po angielsku.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={2} title="Definicje">
          <ol className={OL}>
            <li>Użytkownik – każda osoba korzystająca z Serwisu.</li>
            <li>Konto – osobiste konto Użytkownika w Serwisie.</li>
            <li>Treści – filmy, opisy, miniatury, komentarze i inne materiały w Serwisie.</li>
            <li>
              Premium – płatny dostęp do Treści oznaczonych jako Premium przez określony czas („Okres Premium”). Premium
              jest usługą cyfrową.
            </li>
            <li>Umowa Premium – umowa o Premium zawierana przez Internet między Użytkownikiem a Usługodawcą.</li>
            <li>Operator Płatności – Stripe Payments Europe, Limited z siedzibą w Dublinie (Irlandia).</li>
            <li>
              Konsument – osoba fizyczna, która zawiera umowę niezwiązaną bezpośrednio ze swoją działalnością
              gospodarczą lub zawodową.
            </li>
            <li>
              Przedsiębiorca na prawach konsumenta – osoba fizyczna, która zawiera umowę związaną ze swoją
              działalnością gospodarczą, jeżeli umowa nie ma dla niej charakteru zawodowego. Ma ona prawa Konsumenta
              opisane w § 11 i § 12.
            </li>
            <li>DSA – rozporządzenie (UE) 2022/2065 (Akt o usługach cyfrowych).</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={3} title="Usługi">
          <ol className={OL}>
            <li>
              Bezpłatnie Usługodawca zapewnia: przeglądanie Serwisu i oglądanie Treści publicznych, Konto, oglądanie
              Treści dla zalogowanych, komentowanie i powiadomienia.
            </li>
            <li>Odpłatnie Usługodawca sprzedaje Premium.</li>
            <li>
              Umowa o usługi bezpłatne zostaje zawarta z chwilą rozpoczęcia korzystania z Serwisu, a przy Koncie – z
              chwilą rejestracji. Trwa bezterminowo.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="II" title="Konto i korzystanie z Serwisu">
        <TermsParagraph nr={4} title="Wymagania techniczne i bezpieczeństwo">
          <ol className={OL}>
            <li>
              Do korzystania z Serwisu potrzebne są: urządzenie z dostępem do Internetu, aktualna przeglądarka (Chrome,
              Edge, Firefox lub Safari) z włączonym JavaScript i niezbędnymi plikami cookies, a do założenia Konta –
              adres e-mail.
            </li>
            <li>
              Płynne odtwarzanie filmów wymaga łącza co najmniej ok. 3 Mb/s. Przy wolniejszym łączu jakość obrazu obniża
              się automatycznie.
            </li>
            <li>
              Korzystanie z Internetu wiąże się z zagrożeniami, takimi jak złośliwe oprogramowanie, phishing czy
              przejęcie Konta.{' '}
              <strong>Usługodawca nigdy nie prosi o hasło ani kod logowania</strong> – ani e-mailem, ani SMS-em, ani
              telefonicznie.
            </li>
            <li>W Serwisie nie wolno zamieszczać treści bezprawnych.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={5} title="Konto">
          <ol className={OL}>
            <li>Konto jest bezpłatne. Może je założyć osoba, która ukończyła 16 lat.</li>
            <li>
              Użytkownik podaje prawdziwy adres e-mail i chroni dostęp do Konta. Jeśli podejrzewa, że ktoś inny ma do
              niego dostęp, niezwłocznie to zgłasza.
            </li>
            <li>
              Konto jest osobiste. Nie wolno go udostępniać innym osobom – także po to, by wspólnie korzystać z Premium.
            </li>
            <li>
              Użytkownik może w każdej chwili usunąć Konto w ustawieniach albo przez e-mail. Jeżeli ma aktywne Premium,
              Serwis uprzedza, że po usunięciu Konta straci do niego dostęp.
            </li>
            <li>
              Usługodawca może wypowiedzieć umowę o usługi bezpłatne:
              <ul className={SUB_UL}>
                <li>z ważnych przyczyn, z 30-dniowym wypowiedzeniem (np. gdy kończy działalność Serwisu);</li>
                <li>bez wypowiedzenia – w przypadkach z § 15 ust. 4.</li>
              </ul>
              Jeżeli przyczyną nie jest naruszenie Regulaminu przez Użytkownika, Usługodawca zwraca proporcjonalną część
              ceny za niewykorzystany Okres Premium.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={6} title="Dostęp do Treści">
          <ol className={OL}>
            <li>
              Treści są dostępne na trzech poziomach: publiczne – dla wszystkich; „Dla zalogowanych” – po zalogowaniu na
              Konto; „Premium” – z aktywnym Premium.
            </li>
            <li>Treści można oglądać wyłącznie w Serwisie, na własny, niekomercyjny użytek.</li>
            <li>
              Usługodawca dba o nieprzerwane działanie Serwisu. Planowane prace techniczne w miarę możliwości zapowiada z
              wyprzedzeniem.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="III" title="Premium">
        <TermsParagraph nr={7} title="Oferta i ceny">
          <ol className={OL}>
            <li>
              Warianty i ceny Premium są podane w Serwisie przy zakupie. W dniu wejścia w życie Regulaminu są to: 30 dni
              – 14,99 zł; 3 miesiące kalendarzowe – 29,99 zł.
            </li>
            <li>Ceny są cenami brutto – zawierają wszystkie należne podatki. Nie ma dodatkowych opłat.</li>
            <li>
              <strong>Premium nie odnawia się automatycznie.</strong> To jednorazowy zakup na określony czas, a nie
              subskrypcja. Po zakończeniu Okresu Premium można kupić kolejny.
            </li>
            <li>Przy obniżce ceny Usługodawca podaje także najniższą cenę z 30 dni przed obniżką.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={8} title="Zakup Premium">
          <ol className={OL}>
            <li>
              Aby kupić Premium, Użytkownik: 1) loguje się na Konto; 2) wybiera wariant i walutę; 3) zapoznaje się z
              danymi Usługodawcy, ceną, Okresem Premium i informacją o prawie odstąpienia od umowy; 4) akceptuje
              Regulamin i Politykę prywatności; 5) decyduje, czy chce aktywować Premium od razu (§ 11 ust. 3); 6) klika
              przycisk „Kupuję i płacę”; 7) płaci.
            </li>
            <li>Umowa Premium zostaje zawarta, gdy Operator Płatności potwierdzi płatność.</li>
            <li>
              Usługodawca od razu wysyła e-mail z potwierdzeniem zakupu. Zawiera ono: dane Usługodawcy; numer
              zamówienia, wariant, cenę i datę; informację o prawie odstąpienia od umowy i wzór formularza odstąpienia;
              informację, czy Użytkownik wybrał aktywację od razu; link do Regulaminu w wersji z dnia zakupu.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={9} title="Płatności">
          <ol className={OL}>
            <li>
              Płatności obsługuje Operator Płatności. Dostępne metody (np. karta, BLIK, Apple Pay, Google Pay) są
              pokazane przy zakupie.
            </li>
            <li>Dane karty widzi wyłącznie Operator Płatności – Usługodawca ich nie otrzymuje.</li>
            <li>
              Dowód zakupu Usługodawca wysyła e-mailem. Fakturę wystawia na żądanie zgłoszone przy zakupie albo
              e-mailem.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={10} title="Korzystanie z Premium">
          <ol className={OL}>
            <li>
              Okres Premium liczy się od aktywacji. W tym czasie Użytkownik ma dostęp do wszystkich Treści oznaczonych
              jako Premium.
            </li>
            <li>
              Usługodawca zapewnia, że Premium działa zgodnie z umową przez cały Okres Premium, w tym dostarcza potrzebne
              aktualizacje.
            </li>
            <li>
              Usługodawca może dodawać nowe Treści. Z uzasadnionej przyczyny (np. prawnej, technicznej lub na żądanie
              uprawnionego) może też zmieniać lub usuwać Treści – bez kosztów dla Użytkownika. Jeżeli zmiana istotnie
              pogarsza Premium, Usługodawca informuje o niej e-mailem z wyprzedzeniem, a Użytkownik może w ciągu 30 dni
              od zmiany albo od otrzymania informacji (liczy się późniejsza data) bezpłatnie wypowiedzieć umowę i
              otrzymać zwrot za niewykorzystany Okres Premium.
            </li>
            <li>
              Jeżeli awaria Serwisu uniemożliwia korzystanie z Premium dłużej niż 24 godziny bez przerwy, Okres Premium
              wydłuża się automatycznie o czas awarii. Nie ogranicza to praw z § 12.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="IV" title="Odstąpienie, reklamacje, spory">
        <TermsParagraph nr={11} title="Odstąpienie od umowy">
          <ol className={OL}>
            <li>
              Konsument i Przedsiębiorca na prawach konsumenta mogą odstąpić od Umowy Premium{' '}
              <strong>w ciągu 14 dni od jej zawarcia</strong> – bez podawania przyczyny.
            </li>
            <li>
              Wystarczy przed upływem tego terminu wysłać oświadczenie: przez opcję „Odstąp od umowy” w ustawieniach
              Konta, e-mailem albo pocztą. Można użyć wzoru z potwierdzenia zakupu, ale nie trzeba. Usługodawca od razu
              potwierdza otrzymanie oświadczenia.
            </li>
            <li>
              Aktywacja od razu. Przy zakupie Użytkownik decyduje, kiedy Premium ma się włączyć:
              <ol className={SUB_OL}>
                <li>
                  od razu – jeżeli wyraźnie o to poprosi. Jeżeli potem odstąpi od umowy, płaci tylko za dni, w których
                  Premium było aktywne, a resztę pieniędzy otrzymuje z powrotem. Przykład: Premium na 30 dni za 14,99
                  zł, odstąpienie po 6 dniach – opłata 3,00 zł, zwrot 11,99 zł;
                </li>
                <li>
                  po 14 dniach – jeżeli o aktywację od razu nie poprosi. Wtedy{' '}
                  <strong>odstąpienie jest w pełni bezpłatne</strong>.
                </li>
              </ol>
            </li>
            <li>
              Usługodawca zwraca pieniądze <strong>w ciągu 14 dni od otrzymania oświadczenia</strong>, tą samą metodą
              płatności (chyba że Użytkownik zgodzi się na inną, bez kosztów dla niego). Po odstąpieniu Premium wygasa.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={12} title="Reklamacje">
          <ol className={OL}>
            <li>
              Reklamację można złożyć, jeżeli Premium lub Serwis nie działa zgodnie z umową – np. po zapłacie nie ma
              dostępu, filmy się nie odtwarzają albo jest problem z Kontem lub płatnością.
            </li>
            <li>
              Jeżeli Premium nie działa zgodnie z umową, Użytkownik może żądać naprawienia problemu. Jeżeli to niemożliwe
              albo nieskuteczne – obniżenia ceny, a przy istotnym problemie może odstąpić od umowy i otrzymać zwrot
              pieniędzy.
            </li>
            <li>
              Reklamację można złożyć e-mailem albo przez formularz w Serwisie. Warto podać adres e-mail Konta, opis
              problemu i oczekiwane rozwiązanie – to ułatwia sprawę, ale nie jest obowiązkowe.
            </li>
            <li>
              Usługodawca odpowiada e-mailem <strong>w ciągu 14 dni</strong>.{' '}
              <strong>Brak odpowiedzi w tym terminie oznacza uznanie reklamacji.</strong>
            </li>
            <li>Regulamin nie ogranicza praw, które Konsumentowi przyznają przepisy.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={13} title="Rozwiązywanie sporów">
          <ol className={OL}>
            <li>
              Konsument może skorzystać z bezpłatnej pomocy miejskiego lub powiatowego rzecznika konsumentów, stałego
              polubownego sądu konsumenckiego przy Wojewódzkim Inspektorze Inspekcji Handlowej albo mediacji. Więcej
              informacji: <ExternalLink href="https://www.uokik.gov.pl">www.uokik.gov.pl</ExternalLink>. Udział w takim
              postępowaniu jest dobrowolny dla obu stron.
            </li>
            <li>Spory rozstrzygają sądy właściwe według przepisów ogólnych.</li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="V" title="Treści i moderacja">
        <TermsParagraph nr={14} title="Czego nie wolno">
          <ol className={OL}>
            <li>
              W komentarzach i innych Treściach Użytkowników nie wolno zamieszczać treści: bezprawnych; naruszających
              prawa autorskie lub dobra osobiste; nawołujących do przemocy lub nienawiści; pornograficznych;
              oszukańczych (w tym spamu i podszywania się); ujawniających cudze dane osobowe.
            </li>
            <li>
              Nie wolno także: obchodzić zabezpieczeń Premium; nagrywać, pobierać ani rozpowszechniać Treści Premium;
              udostępniać Konta; automatycznie pobierać danych z Serwisu (scraping); zakłócać działania Serwisu.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={15} title="Zgłoszenia i odwołania">
          <ol className={OL}>
            <li>
              Każdy – także bez Konta – może zgłosić Treść, którą uważa za bezprawną: przyciskiem „Zgłoś” albo e-mailem.
              Zgłoszenie powinno zawierać: wyjaśnienie, dlaczego Treść jest bezprawna; dokładny adres (URL) Treści; imię
              i nazwisko oraz e-mail zgłaszającego (nie są wymagane przy zgłoszeniach przestępstw wobec dzieci);
              oświadczenie, że zgłoszenie jest składane w dobrej wierze.
            </li>
            <li>
              Usługodawca rozpatruje zgłoszenia szybko, starannie i obiektywnie, a o decyzji informuje zgłaszającego.
            </li>
            <li>
              Jeżeli Usługodawca usunie Treść, ograniczy jej widoczność albo zawiesi lub usunie Konto, uzasadnia to
              e-mailem i informuje, jak się odwołać. Odwołanie można złożyć e-mailem w ciągu 6 miesięcy – rozpatruje je
              człowiek. Można też skorzystać z certyfikowanego organu pozasądowego (art. 21 DSA) albo z sądu.
            </li>
            <li>
              Za rażące lub uporczywe naruszanie Regulaminu – w szczególności zamieszczanie treści w oczywisty sposób
              bezprawnych, rozpowszechnianie Treści Premium lub udostępnianie Konta – Usługodawca może zawiesić lub
              usunąć Konto. Najpierw wysyła ostrzeżenie, chyba że byłoby ono bezcelowe.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={16} title="Prawa autorskie">
          <ol className={OL}>
            <li>
              Treści Serwisu – w tym filmy, znaki, wygląd Serwisu i oprogramowanie – są chronione prawem. Należą do
              Usługodawcy albo są przez niego używane na podstawie licencji.
            </li>
            <li>
              Premium daje Użytkownikowi osobiste, nieprzenoszalne prawo do oglądania Treści Premium w Serwisie przez
              Okres Premium.
            </li>
            <li>
              Publikując komentarz, Użytkownik zgadza się, by Usługodawca bezpłatnie go przechowywał i wyświetlał w
              Serwisie, dopóki komentarz nie zostanie usunięty.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="VI" title="Postanowienia końcowe">
        <TermsParagraph nr={17} title="Dane osobowe">
          <p>
            Administratorem danych osobowych jest Usługodawca. Szczegóły – m.in. po co i na jakiej podstawie
            przetwarzamy dane, komu je przekazujemy, jak długo je przechowujemy i jakie prawa ma Użytkownik (w tym
            prawo skargi do Prezesa UODO) – opisuje Polityka prywatności:{' '}
            <SiteLink href="/polityka-prywatnosci">www.pawelperfect.com/polityka-prywatnosci</SiteLink>.
          </p>
        </TermsParagraph>

        <TermsParagraph nr={18} title="Zmiany Regulaminu">
          <ol className={OL}>
            <li>
              Usługodawca może zmienić Regulamin z ważnej przyczyny, np. gdy zmienią się przepisy lub funkcje Serwisu,
              wymaga tego bezpieczeństwo, przeciwdziałanie nadużyciom albo zmiana zasad Operatora Płatności.
            </li>
            <li>
              O zmianie Usługodawca informuje e-mailem i w Serwisie co najmniej 15 dni przed jej wejściem w życie.
              Krótszy termin jest możliwy tylko wtedy, gdy wymagają tego przepisy albo nagłe zagrożenie
              bezpieczeństwa.
            </li>
            <li>Kto nie zgadza się na zmiany, może przed ich wejściem w życie usunąć Konto.</li>
            <li>Kupione wcześniej Premium podlega Regulaminowi w wersji z dnia zakupu.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={19} title="Prawo właściwe">
          <p>
            Regulamin podlega prawu polskiemu. Konsument z innego kraju Unii Europejskiej zachowuje ochronę, którą dają
            mu bezwzględnie obowiązujące przepisy jego kraju.
          </p>
        </TermsParagraph>

        <TermsParagraph nr={20} title="Postanowienia końcowe">
          <ol className={OL}>
            <li>
              Regulamin jest dostępny bezpłatnie na{' '}
              <SiteLink href="/regulamin">www.pawelperfect.com/regulamin</SiteLink> – można go pobrać, zapisać i
              wydrukować.
            </li>
            <li>Jeżeli któreś postanowienie okaże się nieważne, pozostałe nadal obowiązują.</li>
            <li>Regulamin obowiązuje od {formatLegalDatePl()} r.</li>
          </ol>
        </TermsParagraph>
      </TermsChapter>
    </div>
  );
}

/** Full Terms of Service body (English translation, no page chrome), used by the /en/terms page. */
export function TermsContentEn() {
  return (
    <div className="space-y-14">
      <TermsChapter nr="I" title="General provisions">
        <TermsParagraph nr={1} title="Who runs the Service">
          <ol className={OL}>
            <li>
              The website WWW.PAWELPERFECT.COM (the “Service”) is run by:
              <ProviderBlock registry={`NIP (tax ID) ${LEGAL_DOCS_NIP} · REGON (business ID) ${LEGAL_DOCS_REGON}`} />
              (the “Service Provider”).
            </li>
            <li>The Service Provider is also the seller of Premium.</li>
            <li>
              For any matter – questions, complaints, withdrawal from the contract, content notices, appeals – you can
              write to <ContactLink /> or by post to the address in point 1. This email address is also the point of
              contact for users and authorities (Articles 11 and 12 DSA). You can contact us in Polish or in English.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={2} title="Definitions">
          <ol className={OL}>
            <li>User – any person using the Service.</li>
            <li>Account – the User’s personal account in the Service.</li>
            <li>Content – videos, descriptions, thumbnails, comments and other material in the Service.</li>
            <li>
              Premium – paid access to Content marked as Premium for a set time (the “Premium Period”). Premium is a
              digital service.
            </li>
            <li>Premium Contract – the contract for Premium concluded online between the User and the Service Provider.</li>
            <li>Payment Operator – Stripe Payments Europe, Limited, based in Dublin (Ireland).</li>
            <li>
              Consumer – a natural person who concludes a contract not directly related to their business or
              professional activity.
            </li>
            <li>
              Entrepreneur with consumer rights – a natural person who concludes a contract related to their business
              activity, where the contract is not of a professional nature for them. They have the Consumer rights
              described in § 11 and § 12.
            </li>
            <li>DSA – Regulation (EU) 2022/2065 (the Digital Services Act).</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={3} title="Services">
          <ol className={OL}>
            <li>
              Free of charge, the Service Provider offers: browsing the Service and watching public Content, the
              Account, watching Content for signed-in users, commenting and notifications.
            </li>
            <li>For a fee, the Service Provider sells Premium.</li>
            <li>
              The contract for the free services is concluded when you start using the Service and, for the Account,
              when you register. It is concluded for an indefinite period.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="II" title="Account and use of the Service">
        <TermsParagraph nr={4} title="Technical requirements and security">
          <ol className={OL}>
            <li>
              To use the Service you need: a device with internet access, an up-to-date browser (Chrome, Edge, Firefox
              or Safari) with JavaScript and the necessary cookies enabled, and – to create an Account – an email
              address.
            </li>
            <li>
              Smooth video playback needs a connection of at least about 3 Mb/s. On a slower connection the picture
              quality is lowered automatically.
            </li>
            <li>
              Using the internet involves risks such as malware, phishing or Account takeover.{' '}
              <strong>The Service Provider never asks for your password or sign-in code</strong> – not by email, text
              message or phone.
            </li>
            <li>Unlawful content may not be posted in the Service.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={5} title="Account">
          <ol className={OL}>
            <li>The Account is free. Anyone aged 16 or over can create one.</li>
            <li>
              The User gives a real email address and protects access to the Account. If they suspect that someone
              else has access to it, they report it without delay.
            </li>
            <li>
              The Account is personal. It may not be shared with other people – including to share Premium.
            </li>
            <li>
              The User can delete the Account at any time in the settings or by email. If they have active Premium, the
              Service warns them that they will lose access to it once the Account is deleted.
            </li>
            <li>
              The Service Provider may terminate the contract for the free services:
              <ul className={SUB_UL}>
                <li>for important reasons, with 30 days’ notice (e.g. when it closes the Service);</li>
                <li>without notice – in the cases in § 15(4).</li>
              </ul>
              If the reason is not a breach of the Terms by the User, the Service Provider refunds a proportional part
              of the price for the unused Premium Period.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={6} title="Access to Content">
          <ol className={OL}>
            <li>
              Content is available at three levels: public – for everyone; “For signed-in users” – after signing in to
              the Account; “Premium” – with active Premium.
            </li>
            <li>Content may be watched only in the Service, for your own non-commercial use.</li>
            <li>
              The Service Provider takes care that the Service works without interruption. Where possible, it announces
              planned maintenance in advance.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="III" title="Premium">
        <TermsParagraph nr={7} title="Offer and prices">
          <ol className={OL}>
            <li>
              The Premium options and prices are shown in the Service at purchase. On the day these Terms take effect
              they are: 30 days – PLN 14.99; 3 calendar months – PLN 29.99.
            </li>
            <li>Prices are gross prices – they include all applicable taxes. There are no extra fees.</li>
            <li>
              <strong>Premium does not renew automatically.</strong> It is a one-time purchase for a set time, not a
              subscription. When the Premium Period ends, you can buy another one.
            </li>
            <li>When a price is reduced, the Service Provider also shows the lowest price from the 30 days before the reduction.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={8} title="Buying Premium">
          <ol className={OL}>
            <li>
              To buy Premium, the User: 1) signs in to the Account; 2) chooses the option and the currency; 3) reads the
              Service Provider’s details, the price, the Premium Period and the information on the right of withdrawal;
              4) accepts the Terms and the Privacy Policy; 5) decides whether to activate Premium right away (§ 11(3));
              6) clicks the “Buy and pay” button; 7) pays.
            </li>
            <li>The Premium Contract is concluded when the Payment Operator confirms the payment.</li>
            <li>
              The Service Provider immediately sends an email confirming the purchase. It contains: the Service
              Provider’s details; the order number, option, price and date; information on the right of withdrawal and
              a model withdrawal form; information on whether the User chose activation right away; a link to the Terms
              in the version in force on the day of purchase.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={9} title="Payments">
          <ol className={OL}>
            <li>
              Payments are handled by the Payment Operator. The available methods (e.g. card, BLIK, Apple Pay, Google
              Pay) are shown at purchase.
            </li>
            <li>Only the Payment Operator sees card details – the Service Provider does not receive them.</li>
            <li>
              The Service Provider sends proof of purchase by email. It issues an invoice on request made at purchase or
              by email.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={10} title="Using Premium">
          <ol className={OL}>
            <li>
              The Premium Period runs from activation. During it the User has access to all Content marked as Premium.
            </li>
            <li>
              The Service Provider ensures that Premium works as agreed for the whole Premium Period, including by
              providing the necessary updates.
            </li>
            <li>
              The Service Provider may add new Content. For a justified reason (e.g. legal, technical or at the request
              of a rights holder) it may also change or remove Content – at no cost to the User. If a change makes
              Premium significantly worse, the Service Provider informs the User by email in advance, and the User may,
              within 30 days of the change or of receiving the information (whichever is later), terminate the contract
              free of charge and get a refund for the unused Premium Period.
            </li>
            <li>
              If a failure of the Service prevents the use of Premium for more than 24 hours without a break, the Premium
              Period is automatically extended by the length of the failure. This does not limit the rights in § 12.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="IV" title="Withdrawal, complaints, disputes">
        <TermsParagraph nr={11} title="Withdrawal from the contract">
          <ol className={OL}>
            <li>
              A Consumer and an Entrepreneur with consumer rights may withdraw from the Premium Contract{' '}
              <strong>within 14 days of its conclusion</strong> – without giving a reason.
            </li>
            <li>
              It is enough to send a statement before this period ends: with the “Withdraw from the contract” option in
              the Account settings, by email or by post. You may use the model form from the purchase confirmation, but
              you do not have to. The Service Provider confirms receipt of the statement right away.
            </li>
            <li>
              Activation right away. At purchase the User decides when Premium should start:
              <ol className={SUB_OL}>
                <li>
                  right away – if they expressly ask for it. If they then withdraw from the contract, they pay only for
                  the days on which Premium was active and get the rest of the money back. Example: 30-day Premium for
                  PLN 14.99, withdrawal after 6 days – charge PLN 3.00, refund PLN 11.99;
                </li>
                <li>
                  after 14 days – if they do not ask for activation right away. Then{' '}
                  <strong>withdrawal is completely free of charge</strong>.
                </li>
              </ol>
            </li>
            <li>
              The Service Provider refunds the money <strong>within 14 days of receiving the statement</strong>, using
              the same payment method (unless the User agrees to another one, at no cost to them). After withdrawal,
              Premium ends.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={12} title="Complaints">
          <ol className={OL}>
            <li>
              You can make a complaint if Premium or the Service does not work as agreed – e.g. there is no access after
              payment, videos do not play, or there is a problem with the Account or a payment.
            </li>
            <li>
              If Premium does not work as agreed, the User may demand that the problem be fixed. If that is impossible
              or does not work – a price reduction, and if the problem is significant they may withdraw from the
              contract and get their money back.
            </li>
            <li>
              A complaint can be made by email or through a form in the Service. It helps to give the Account email
              address, a description of the problem and the solution you expect – this makes things easier but is not
              mandatory.
            </li>
            <li>
              The Service Provider replies by email <strong>within 14 days</strong>.{' '}
              <strong>No reply within this period means the complaint is accepted.</strong>
            </li>
            <li>These Terms do not limit the rights that the law gives the Consumer.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={13} title="Resolving disputes">
          <ol className={OL}>
            <li>
              A Consumer may use the free help of a municipal or district consumer ombudsman, a permanent consumer
              arbitration court at the Provincial Inspector of Trade Inspection, or mediation. More information:{' '}
              <ExternalLink href="https://www.uokik.gov.pl">www.uokik.gov.pl</ExternalLink>. Taking part in such
              proceedings is voluntary for both parties.
            </li>
            <li>Disputes are settled by the courts with jurisdiction under the general rules.</li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="V" title="Content and moderation">
        <TermsParagraph nr={14} title="What is not allowed">
          <ol className={OL}>
            <li>
              Comments and other User Content may not contain content that is: unlawful; infringing copyright or
              personal rights; inciting violence or hatred; pornographic; fraudulent (including spam and
              impersonation); disclosing other people’s personal data.
            </li>
            <li>
              It is also not allowed to: get around Premium protections; record, download or distribute Premium
              Content; share the Account; automatically collect data from the Service (scraping); disrupt the Service.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={15} title="Notices and appeals">
          <ol className={OL}>
            <li>
              Anyone – also without an Account – can report Content they consider unlawful: with the “Report” button or
              by email. The notice should contain: an explanation of why the Content is unlawful; the exact address
              (URL) of the Content; the name and email of the person reporting (not required for notices of offences
              against children); a statement that the notice is made in good faith.
            </li>
            <li>
              The Service Provider handles notices quickly, carefully and objectively, and informs the person reporting
              of its decision.
            </li>
            <li>
              If the Service Provider removes Content, restricts its visibility, or suspends or deletes an Account, it
              gives the reasons by email and explains how to appeal. An appeal can be made by email within 6 months – it
              is reviewed by a human. You can also use a certified out-of-court body (Article 21 DSA) or a court.
            </li>
            <li>
              For serious or persistent breaches of the Terms – in particular posting manifestly unlawful content,
              distributing Premium Content or sharing the Account – the Service Provider may suspend or delete the
              Account. It sends a warning first, unless a warning would be pointless.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={16} title="Copyright">
          <ol className={OL}>
            <li>
              The Content of the Service – including videos, marks, the look of the Service and the software – is
              protected by law. It belongs to the Service Provider or is used by it under a licence.
            </li>
            <li>
              Premium gives the User a personal, non-transferable right to watch Premium Content in the Service during
              the Premium Period.
            </li>
            <li>
              By posting a comment, the User agrees that the Service Provider may store and display it in the Service
              free of charge until the comment is deleted.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="VI" title="Final provisions">
        <TermsParagraph nr={17} title="Personal data">
          <p>
            The controller of personal data is the Service Provider. The details – including why and on what basis we
            process data, who we share it with, how long we keep it and what rights the User has (including the right
            to lodge a complaint with the President of UODO) – are in the Privacy Policy:{' '}
            <SiteLink href="/en/privacy-policy">www.pawelperfect.com/en/privacy-policy</SiteLink>.
          </p>
        </TermsParagraph>

        <TermsParagraph nr={18} title="Changes to the Terms">
          <ol className={OL}>
            <li>
              The Service Provider may change the Terms for an important reason, e.g. when the law or the features of
              the Service change, or when security, preventing abuse or a change in the Payment Operator’s rules
              requires it.
            </li>
            <li>
              The Service Provider announces a change by email and in the Service at least 15 days before it takes
              effect. A shorter period is possible only when the law or a sudden security threat requires it.
            </li>
            <li>Anyone who does not agree with the changes may delete their Account before they take effect.</li>
            <li>Premium bought earlier is governed by the Terms in the version in force on the day of purchase.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={19} title="Governing law">
          <p>
            These Terms are governed by Polish law. A Consumer from another European Union country keeps the protection
            given by the mandatory laws of their country.
          </p>
        </TermsParagraph>

        <TermsParagraph nr={20} title="Final provisions">
          <ol className={OL}>
            <li>
              The Terms are available free of charge at{' '}
              <SiteLink href="/en/terms">www.pawelperfect.com/en/terms</SiteLink> – you can download, save and print
              them.
            </li>
            <li>If any provision turns out to be invalid, the others remain in force.</li>
            <li>These Terms are effective as of {formatLegalDateEn()}.</li>
          </ol>
        </TermsParagraph>
      </TermsChapter>
    </div>
  );
}

const TABLE = 'w-full border-collapse text-left text-[14px] leading-[1.5]';
const TH = 'border-b-2 border-[var(--chan-ink)]/15 py-2 pr-3 align-bottom font-black text-[var(--chan-ink)]';
const TD = 'border-b border-[var(--chan-ink)]/10 py-2 pr-3 align-top';

/** One row of the "purpose → legal basis → how long" table. */
function PurposeRow({ purpose, basis, period }: { purpose: React.ReactNode; basis: React.ReactNode; period: React.ReactNode }) {
  return (
    <tr>
      <td className={TD}>{purpose}</td>
      <td className={TD}>{basis}</td>
      <td className={TD}>{period}</td>
    </tr>
  );
}

/** Full Privacy Policy body (no page chrome), shared by the /polityka-prywatnosci page and the legal sheet. */
export function PolitykaContent() {
  return (
    <div className="space-y-10">
      <LegalSection nr="1" title="Administrator i kontakt">
        <p>
          Administratorem Twoich danych osobowych jest Usługodawca, który prowadzi serwis WWW.PAWELPERFECT.COM
          („Serwis”):
          <ProviderBlock registry={`NIP ${LEGAL_DOCS_NIP} · REGON ${LEGAL_DOCS_REGON}`} />
        </p>
        <p>
          We wszystkich sprawach dotyczących danych osobowych napisz na <ContactLink /> albo pocztą na adres powyżej.
          Usługodawca nie wyznaczył inspektora ochrony danych. Pojęcia pisane wielką literą (np. Konto, Premium) mają
          znaczenie z Regulaminu.
        </p>
      </LegalSection>

      <LegalSection nr="2" title="Jakie dane i skąd">
        <p>Usługodawca przetwarza tylko te dane, które są potrzebne do działania Serwisu:</p>
        <ol className={OL}>
          <li>
            Konto: e-mail (bez niego nie założysz Konta), hasło (zapisane wyłącznie jako skrót kryptograficzny),
            pseudonim, awatar, język, logowanie dwuetapowe, klucze dostępu (klucz publiczny, identyfikator i nazwa
            urządzenia; klucz prywatny zostaje na Twoim urządzeniu), data akceptacji Regulaminu. Przy logowaniu przez
            Google – e-mail i identyfikator, które przekazuje Google.
          </li>
          <li>
            Aktywność: komentarze, reakcje, subskrypcje kanałów, powiadomienia, zgłoszenia treści i historia
            oglądania (miejsce, w którym przerwałeś film). Pseudonim, awatar i komentarze są publiczne.
          </li>
          <li>
            Zakupy i wpłaty (Premium i napiwki): wariant, kwota, waluta, data, status, identyfikatory płatności, okres
            Premium i zgody wyrażone przy zakupie. Operator Płatności (Stripe) otrzymuje też Twój e-mail. Danych karty
            Usługodawca nie otrzymuje.
          </li>
          <li>Korespondencja: wiadomości, które wysyłasz na adres Usługodawcy, wraz z Twoim adresem e-mail.</li>
          <li>
            Dane techniczne: adres IP, dane przeglądarki (np. jej rodzaj i system), czas logowania i przebieg
            odtwarzania – zapisywane automatycznie, gdy korzystasz z Serwisu.
          </li>
          <li>
            Statystyki Serwisu: odwiedzona strona (bez parametrów adresu), domena strony, z której przyszedłeś, kraj,
            rodzaj urządzenia, przeglądarka i system, szybkość ładowania strony oraz jakość odtwarzania filmów (czas
            startu, buforowanie, błędy, obejrzane fragmenty). Adresu IP nie zapisujemy: z adresu IP i danych
            przeglądarki tworzymy skrót z losową wartością, którą codziennie zmieniamy i kasujemy, więc następnego dnia
            nie da się Cię rozpoznać. Statystyk nie łączymy z Kontem. Gdy przeglądarka wysyła sygnał Global Privacy
            Control lub Do Not Track, statystyk nie zbieramy; to także sposób na sprzeciw.
          </li>
        </ol>
        <p>
          Źródła danych: Ty (formularze, komentarze, wiadomości), Twoja przeglądarka (dane techniczne), Google (przy
          logowaniu przez Google) i Operator Płatności (status płatności).
        </p>
      </LegalSection>

      <LegalSection nr="3" title="Po co, na jakiej podstawie i jak długo">
        <p>Podstawy prawne to art. 6 ust. 1 RODO:</p>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead>
              <tr>
                <th scope="col" className={TH}>Cel</th>
                <th scope="col" className={TH}>Podstawa</th>
                <th scope="col" className={TH}>Jak długo</th>
              </tr>
            </thead>
            <tbody>
              <PurposeRow
                purpose="Konto, logowanie i korzystanie z Serwisu"
                basis="umowa – Regulamin (lit. b)"
                period={`do usunięcia Konta; Konto z niepotwierdzonym e-mailem usuwamy po 7 dniach; sesja logowania wygasa po 30 dniach`}
              />
              <PurposeRow
                purpose="Komentarze, reakcje, subskrypcje i powiadomienia"
                basis="umowa (lit. b)"
                period="do usunięcia przez Ciebie albo do usunięcia Konta; treść usuniętego komentarza kasujemy po 30 dniach"
              />
              <PurposeRow
                purpose="Sprzedaż Premium, napiwki, potwierdzenia zakupu"
                basis="umowa (lit. b)"
                period="do końca umowy, potem jak niżej"
              />
              <PurposeRow
                purpose="Rozliczenia podatkowe i rachunkowe"
                basis="obowiązek prawny (lit. c)"
                period="5 lat od końca roku, w którym powstał obowiązek podatkowy"
              />
              <PurposeRow
                purpose="Reklamacje, odstąpienie od umowy, odpowiedzi na wiadomości"
                basis="umowa i obowiązki z przepisów konsumenckich (lit. b i c); w pozostałych sprawach uzasadniony interes – odpowiedź na wiadomość (lit. f)"
                period="do załatwienia sprawy, potem do przedawnienia roszczeń"
              />
              <PurposeRow
                purpose="Zgłoszenia treści, moderacja i odwołania (DSA)"
                basis="obowiązek prawny (lit. c)"
                period="do rozpatrzenia sprawy i upływu terminu na odwołanie (6 miesięcy)"
              />
              <PurposeRow
                purpose="E-maile o nowych filmach"
                basis="Twoja zgoda (lit. a) – wycofasz ją linkiem w każdej wiadomości"
                period="do wycofania zgody"
              />
              <PurposeRow
                purpose="Bezpieczeństwo, ochrona przed nadużyciami i botami, liczenie wyświetleń, naprawa błędów"
                basis="uzasadniony interes – bezpieczny i działający Serwis (lit. f)"
                period={`adres IP i dane przeglądarki zapisane w naszej bazie usuwamy po ${TECHNICAL_DATA_RETENTION_DAYS} dniach; liczniki zabezpieczeń – najwyżej godzinę; niezaliczone sesje odtwarzania – po 30 dniach; logi techniczne serwera są nadpisywane automatycznie, gdy osiągną limit rozmiaru`}
              />
              <PurposeRow
                purpose="Statystyki Serwisu"
                basis="uzasadniony interes – wiedza, jak działa Serwis (lit. f)"
                period={`zdarzenia statystyczne – ${TELEMETRY_RAW_RETENTION_DAYS} dni; dzienne zestawienia – ${TELEMETRY_AGGREGATE_RETENTION_MONTHS} miesięcy`}
              />
              <PurposeRow
                purpose="Kopie zapasowe"
                basis="uzasadniony interes – odtworzenie Serwisu po awarii (lit. f)"
                period="kopie kasujemy automatycznie po 30 dniach"
              />
              <PurposeRow
                purpose="Ustalenie, dochodzenie i obrona roszczeń"
                basis="uzasadniony interes (lit. f)"
                period="do przedawnienia roszczeń"
              />
            </tbody>
          </table>
        </div>
        <p>
          Po usunięciu Konta kasujemy dane logowania, awatar, zgody i treść Twoich komentarzy, usuwamy Twój adres z
          listy mailingowej, a e-mail i pseudonim anonimizujemy. Wygasłe sesje i linki z e-maili kasujemy codziennie.
          Dane zakupów i wpłat zostają tak długo, jak wymagają tego przepisy podatkowe.
        </p>
      </LegalSection>

      <LegalSection nr="4" title="Komu przekazujemy dane">
        <p>Dane przetwarzają na zlecenie Usługodawcy (podmioty przetwarzające):</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Hetzner (Niemcy, Norymberga): serwer, baza danych, obsługa poczty przychodzącej;</li>
          <li>
            Cloudflare: sieć i ochrona przed atakami i botami (w tym Turnstile na formularzach), przechowywanie filmów,
            miniatur i zaszyfrowanych kopii zapasowych, przyjmowanie poczty;
          </li>
          <li>Amazon Web Services (Amazon SES, region Sztokholm w UE): wysyłka e-maili;</li>
          <li>Resend: wysyłka e-maili awaryjnie, gdy główny dostawca nie może wysłać;</li>
          <li>Google: archiwalna kopia wiadomości wysłanych na adres Usługodawcy (Gmail).</li>
        </ul>
        <p>
          Odrębnymi administratorami są: Stripe i operator wybranej metody płatności (np. BLIK, Przelewy24, PayPal)
          oraz Google przy logowaniu przez Google. Każdy z nich przetwarza dane według własnej polityki prywatności.
        </p>
        <p>
          Pseudonim, awatar i komentarze widzą wszyscy odwiedzający Serwis. Dane mogą też otrzymać organy publiczne, gdy
          wymagają tego przepisy. Usługodawca nie sprzedaje danych.
        </p>
      </LegalSection>

      <LegalSection nr="5" title="Przekazywanie danych poza EOG">
        <p>
          Cloudflare, Amazon Web Services, Resend, Stripe i Google mogą przekazywać dane do USA. Podstawą jest decyzja
          Komisji Europejskiej o odpowiednim stopniu ochrony (Data Privacy Framework) – wobec firm, które do niego
          przystąpiły – albo standardowe klauzule umowne zatwierdzone przez Komisję Europejską. Kopię zabezpieczeń
          prześlemy na prośbę wysłaną na <ContactLink />.
        </p>
      </LegalSection>

      <LegalSection nr="6" title="Pliki cookies i podobne technologie">
        <p>
          Serwis używa tylko cookies i pamięci przeglądarki niezbędnych do funkcji, z których korzystasz. Dlatego nie
          prosi o zgodę. Nie ma cookies reklamowych ani śledzących.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><CookieName>pp.*</CookieName>: logowanie, do 30 dni (zapamiętanie urządzenia przy logowaniu dwuetapowym – 7 dni, jeśli je wybierzesz);</li>
          <li><CookieName>app-language</CookieName>: język, rok;</li>
          <li>
            <CookieName>__stripe_mid</CookieName>, <CookieName>__stripe_sid</CookieName>: ochrona płatności przed
            oszustwami, dopiero po otwarciu okna płatności, do roku (<CookieName>__stripe_sid</CookieName> – 30 minut);
          </li>
          <li><CookieName>g_state</CookieName>: logowanie przez Google, po otwarciu okna logowania, do roku;</li>
          <li>
            pamięć przeglądarki (localStorage i sessionStorage): Twoje ustawienia, np. wyciszenie dźwięku, napisy,
            jakość i prędkość odtwarzania, miejsce, w którym przerwałeś film (bez logowania, do 30 filmów), ostatnio
            wybrana metoda płatności. Zostają do czasu, gdy wyczyścisz dane przeglądarki; dane sesyjne znikają po
            zamknięciu karty.
          </li>
        </ul>
        <p>Formularze logowania chroni Cloudflare Turnstile, bez cookies.</p>
        <p>Statystyki z pkt 2 działają bez cookies i bez pamięci przeglądarki.</p>
        <p>Cookies możesz usunąć lub zablokować w ustawieniach przeglądarki; bez nich nie zalogujesz się.</p>
      </LegalSection>

      <LegalSection nr="7" title="Twoje prawa">
        <p>Masz prawo:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>dostępu do swoich danych i otrzymania ich kopii;</li>
          <li>sprostowania danych;</li>
          <li>usunięcia danych;</li>
          <li>ograniczenia przetwarzania;</li>
          <li>przenoszenia danych;</li>
          <li>sprzeciwu wobec przetwarzania opartego na uzasadnionym interesie (lit. f);</li>
          <li>cofnięcia zgody w każdej chwili – bez wpływu na wcześniejsze przetwarzanie;</li>
          <li>
            skargi do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa,{' '}
            <ExternalLink href="https://uodo.gov.pl">uodo.gov.pl</ExternalLink>).
          </li>
        </ul>
        <p>
          Dane Konta zmienisz, a Konto usuniesz w ustawieniach Konta. W innych sprawach napisz na <ContactLink />.
          Usługodawca odpowiada bez zbędnej zwłoki, najpóźniej w ciągu miesiąca.
        </p>
        <p>
          Kopię swoich danych pobierzesz w ustawieniach konta („Pobierz moje dane (JSON)”). Eksport obejmuje do 10 000
          najnowszych pozycji każdej kategorii aktywności (m.in. historia odtwarzania, powiadomienia, zdarzenia e-mail);
          jeśli masz więcej danych, plik zawiera informację o obcięciu — w takim przypadku napisz do nas, a przekażemy
          pełne dane.
        </p>
      </LegalSection>

      <LegalSection nr="8" title="Czy musisz podać dane">
        <p>
          Podanie danych jest dobrowolne. E-mail jest jednak potrzebny do założenia Konta, a dane potrzebne do płatności
          – do zakupu Premium; bez nich nie zawrzesz tych umów. Treści publiczne obejrzysz bez podawania jakichkolwiek
          danych.
        </p>
      </LegalSection>

      <LegalSection nr="9" title="Profilowanie i decyzje automatyczne">
        <p>
          Usługodawca nie profiluje Cię i nie podejmuje wobec Ciebie decyzji wyłącznie automatycznie, które wywołują
          skutki prawne. Automatyczne zabezpieczenia (np. limit prób logowania, Turnstile) mogą chwilowo zatrzymać
          podejrzane działanie; jeśli dotknie to Ciebie, napisz – sprawę sprawdzi człowiek.
        </p>
      </LegalSection>

      <LegalSection nr="10" title="Bezpieczeństwo">
        <p>
          Połączenie z Serwisem jest szyfrowane (HTTPS). Hasła są zapisane wyłącznie jako skróty kryptograficzne. Przy
          ustawianiu hasła sprawdzamy, czy nie wyciekło: do serwisu Have I Been Pwned trafia tylko fragment skrótu
          hasła, nigdy samo hasło. Możesz włączyć logowanie dwuetapowe i klucze dostępu. Kopie zapasowe są
          szyfrowane. Dostęp do danych mają tylko osoby upoważnione przez Usługodawcę, a panel administracyjny jest dodatkowo chroniony.
        </p>
      </LegalSection>

      <LegalSection nr="11" title="Zmiany Polityki">
        <p>O zmianach Polityki prywatności poinformujemy w Serwisie i zmienimy datę na górze strony.</p>
      </LegalSection>
    </div>
  );
}

/** Full Privacy Policy body (English translation, no page chrome), used by the /en/privacy-policy page. */
export function PrivacyContentEn() {
  return (
    <div className="space-y-10">
      <LegalSection nr="1" title="Controller and contact">
        <p>
          The controller of your personal data is the Service Provider, which runs the website WWW.PAWELPERFECT.COM
          (the “Service”):
          <ProviderBlock registry={`NIP (tax ID) ${LEGAL_DOCS_NIP} · REGON (business ID) ${LEGAL_DOCS_REGON}`} />
        </p>
        <p>
          For any matter concerning personal data, write to <ContactLink /> or by post to the address above. The
          Service Provider has not appointed a data protection officer. Capitalised terms (e.g. Account, Premium) have
          the meaning given in the Terms.
        </p>
      </LegalSection>

      <LegalSection nr="2" title="What data and where it comes from">
        <p>The Service Provider processes only the data needed for the Service to work:</p>
        <ol className={OL}>
          <li>
            Account: email (you cannot create an Account without it), password (stored only as a cryptographic hash),
            nickname, avatar, language, two-step sign-in, passkeys (public key, identifier and device name; the private
            key stays on your device), the date you accepted the Terms. With Google sign-in – the email and identifier
            that Google provides.
          </li>
          <li>
            Activity: comments, reactions, channel subscriptions, notifications, content notices and viewing history
            (where you stopped a video). Your nickname, avatar and comments are public.
          </li>
          <li>
            Purchases and payments (Premium and tips): option, amount, currency, date, status, payment identifiers,
            Premium Period and the consents given at purchase. The Payment Operator (Stripe) also receives your email.
            The Service Provider does not receive card details.
          </li>
          <li>Correspondence: the messages you send to the Service Provider’s address, with your email address.</li>
          <li>
            Technical data: IP address, browser data (e.g. its type and operating system), sign-in times and the
            course of playback – recorded automatically when you use the Service.
          </li>
          <li>
            Service statistics: the page visited (without address parameters), the domain of the page you came from,
            country, device type, browser and operating system, page loading speed and video playback quality (start-up
            time, buffering, errors, parts watched). We do not store your IP address: we turn the IP address and
            browser data into a hash with a random value that we change and delete every day, so you cannot be
            recognised the next day. Statistics are not linked to your Account. When your browser sends a Global
            Privacy Control or Do Not Track signal, we collect no statistics; this is also a way to object.
          </li>
        </ol>
        <p>
          Sources of data: you (forms, comments, messages), your browser (technical data), Google (with Google sign-in)
          and the Payment Operator (payment status).
        </p>
      </LegalSection>

      <LegalSection nr="3" title="Why, on what basis and for how long">
        <p>The legal bases are in Article 6(1) GDPR:</p>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead>
              <tr>
                <th scope="col" className={TH}>Purpose</th>
                <th scope="col" className={TH}>Basis</th>
                <th scope="col" className={TH}>How long</th>
              </tr>
            </thead>
            <tbody>
              <PurposeRow
                purpose="Account, sign-in and use of the Service"
                basis="contract – the Terms (point (b))"
                period="until the Account is deleted; an Account with an unconfirmed email is deleted after 7 days; a sign-in session expires after 30 days"
              />
              <PurposeRow
                purpose="Comments, reactions, subscriptions and notifications"
                basis="contract (point (b))"
                period="until you delete them or the Account is deleted; the text of a deleted comment is erased after 30 days"
              />
              <PurposeRow
                purpose="Selling Premium, tips, purchase confirmations"
                basis="contract (point (b))"
                period="until the contract ends, then as below"
              />
              <PurposeRow
                purpose="Tax and accounting"
                basis="legal obligation (point (c))"
                period="5 years from the end of the year in which the tax obligation arose"
              />
              <PurposeRow
                purpose="Complaints, withdrawal from the contract, replies to messages"
                basis="contract and consumer-law obligations (points (b) and (c)); otherwise legitimate interest – replying to a message (point (f))"
                period="until the matter is resolved, then until claims are time-barred"
              />
              <PurposeRow
                purpose="Content notices, moderation and appeals (DSA)"
                basis="legal obligation (point (c))"
                period="until the matter is decided and the appeal period (6 months) has passed"
              />
              <PurposeRow
                purpose="Emails about new videos"
                basis="your consent (point (a)) – withdraw it with the link in every message"
                period="until you withdraw consent"
              />
              <PurposeRow
                purpose="Security, protection against abuse and bots, counting views, fixing errors"
                basis="legitimate interest – a secure, working Service (point (f))"
                period={`we erase IP addresses and browser data stored in our database after ${TECHNICAL_DATA_RETENTION_DAYS} days; security counters – one hour at most; uncounted playback sessions – after 30 days; technical server logs are overwritten automatically when they reach their size limit`}
              />
              <PurposeRow
                purpose="Service statistics"
                basis="legitimate interest – knowing how the Service works (point (f))"
                period={`statistics events – ${TELEMETRY_RAW_RETENTION_DAYS} days; daily summaries – ${TELEMETRY_AGGREGATE_RETENTION_MONTHS} months`}
              />
              <PurposeRow
                purpose="Backups"
                basis="legitimate interest – restoring the Service after a failure (point (f))"
                period="backups are deleted automatically after 30 days"
              />
              <PurposeRow
                purpose="Establishing, pursuing and defending claims"
                basis="legitimate interest (point (f))"
                period="until claims are time-barred"
              />
            </tbody>
          </table>
        </div>
        <p>
          When the Account is deleted, we erase sign-in data, avatar, consents and the text of your comments, remove
          your address from our mailing list, and anonymise your email and nickname. Expired sessions and email links
          are erased daily. Purchase and payment data are kept as long as tax law requires.
        </p>
      </LegalSection>

      <LegalSection nr="4" title="Who we share data with">
        <p>Data is processed on the Service Provider’s behalf (processors) by:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Hetzner (Germany, Nuremberg): server, database, handling of incoming mail;</li>
          <li>
            Cloudflare: network and protection against attacks and bots (including Turnstile on forms), storage of
            videos, thumbnails and encrypted backups, receiving mail;
          </li>
          <li>Amazon Web Services (Amazon SES, Stockholm region in the EU): sending emails;</li>
          <li>Resend: sending emails as a fallback when the main provider cannot send;</li>
          <li>Google: an archive copy of messages sent to the Service Provider’s address (Gmail).</li>
        </ul>
        <p>
          Separate controllers are: Stripe and the operator of the payment method you choose (e.g. BLIK, Przelewy24,
          PayPal), and Google when you sign in with Google. Each of them processes data under its own privacy policy.
        </p>
        <p>
          Your nickname, avatar and comments are visible to everyone visiting the Service. Public authorities may also
          receive data when the law requires it. The Service Provider does not sell data.
        </p>
      </LegalSection>

      <LegalSection nr="5" title="Transfers outside the EEA">
        <p>
          Cloudflare, Amazon Web Services, Resend, Stripe and Google may transfer data to the USA. The basis is the
          European Commission’s adequacy decision (the Data Privacy Framework) – for companies that have joined it – or
          standard contractual clauses approved by the European Commission. We will send a copy of the safeguards on
          request sent to <ContactLink />.
        </p>
      </LegalSection>

      <LegalSection nr="6" title="Cookies and similar technologies">
        <p>
          The Service uses only cookies and browser storage needed for the features you use. That is why it does not
          ask for consent. There are no advertising or tracking cookies.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><CookieName>pp.*</CookieName>: sign-in, up to 30 days (remembering a device for two-step sign-in – 7 days, if you choose it);</li>
          <li><CookieName>app-language</CookieName>: language, one year;</li>
          <li>
            <CookieName>__stripe_mid</CookieName>, <CookieName>__stripe_sid</CookieName>: protecting payments from
            fraud, only after you open the payment window, up to one year (<CookieName>__stripe_sid</CookieName> – 30 minutes);
          </li>
          <li><CookieName>g_state</CookieName>: Google sign-in, after you open the sign-in window, up to one year;</li>
          <li>
            browser storage (localStorage and sessionStorage): your settings, e.g. muted sound, captions, playback
            quality and speed, where you stopped a video (without signing in, up to 30 videos), the payment method you
            chose last. They stay until you clear your browser data; session data disappears when you close the tab.
          </li>
        </ul>
        <p>Sign-in forms are protected by Cloudflare Turnstile, without cookies.</p>
        <p>The statistics described in section 2 work without cookies and without browser storage.</p>
        <p>You can delete or block cookies in your browser settings; without them you cannot sign in.</p>
      </LegalSection>

      <LegalSection nr="7" title="Your rights">
        <p>You have the right to:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>access your data and receive a copy;</li>
          <li>have your data corrected;</li>
          <li>have your data deleted;</li>
          <li>restriction of processing;</li>
          <li>data portability;</li>
          <li>object to processing based on legitimate interest (point (f));</li>
          <li>withdraw consent at any time – without affecting earlier processing;</li>
          <li>
            lodge a complaint with the President of the Personal Data Protection Office (UODO, ul. Stawki 2, 00-193
            Warszawa, Poland, <ExternalLink href="https://uodo.gov.pl">uodo.gov.pl</ExternalLink>).
          </li>
        </ul>
        <p>
          You can change Account data and delete the Account in the Account settings. For anything else, write to{' '}
          <ContactLink />. The Service Provider replies without undue delay, within one month at the latest.
        </p>
        <p>
          You can download a copy of your data in the account settings (“Download my data (JSON)”). The export covers up
          to the 10,000 most recent items of each activity category (including playback history, notifications and
          e-mail events); if you have more data, the file states that it was truncated — in that case write to us and we
          will provide the full data.
        </p>
      </LegalSection>

      <LegalSection nr="8" title="Do you have to provide data">
        <p>
          Providing data is voluntary. However, an email is needed to create an Account, and payment data to buy
          Premium; without them these contracts cannot be concluded. You can watch public Content without giving any
          data.
        </p>
      </LegalSection>

      <LegalSection nr="9" title="Profiling and automated decisions">
        <p>
          The Service Provider does not profile you and does not make decisions about you based solely on automated
          processing that have legal effects. Automatic safeguards (e.g. the sign-in attempt limit, Turnstile) may
          briefly stop suspicious activity; if this affects you, write to us – a human will look into it.
        </p>
      </LegalSection>

      <LegalSection nr="10" title="Security">
        <p>
          The connection to the Service is encrypted (HTTPS). Passwords are stored only as cryptographic hashes. When you
          set a password, we check whether it has leaked: only a fragment of the password’s hash goes to the Have I Been
          Pwned service, never the password itself. You can turn on two-step sign-in and passkeys. Backups are
          encrypted. Only people authorised by the Service Provider have access to the data, and the admin panel has extra protection.
        </p>
      </LegalSection>

      <LegalSection nr="11" title="Changes to the Policy">
        <p>We will announce changes to the Privacy Policy in the Service and update the date at the top of the page.</p>
      </LegalSection>
    </div>
  );
}
