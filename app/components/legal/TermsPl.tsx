import { formatLegalDatePl } from '@/lib/legal/version';
import { TermsChapter, TermsParagraph, ContactLink, SiteLink, ExternalLink, ProviderBlock, OL, SUB_UL, SUB_OL, LEGAL_DOCS_NIP, LEGAL_DOCS_REGON } from './legal-shared';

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
