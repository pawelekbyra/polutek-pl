import { TECHNICAL_DATA_RETENTION_DAYS } from '@/lib/modules/privacy/domain/retention';
import { TELEMETRY_AGGREGATE_RETENTION_MONTHS, TELEMETRY_RAW_RETENTION_DAYS } from '@/lib/telemetry/retention';
import { LegalSection, ContactLink, ExternalLink, ProviderBlock, CookieName, PurposeRow, OL, TABLE, TH, LEGAL_DOCS_NIP, LEGAL_DOCS_REGON } from './legal-shared';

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
