# Amazon SES jako główny dostawca poczty

Stan: 2026-10-11 (trasa odbić i skarg SNS: 2026-12-03). Bez sekretów. Część projektu „rozgrzewanie mailingu” ([`MAILING-WARMUP.md`](MAILING-WARMUP.md)). Przełączenie na pełno (decyzja właściciela 2026-10-11): strona nie ma jeszcze użytkowników, poczty jest mało, a wcześniejsi dostawcy (Resend, Postmark, własny serwer) kończyli u Hotmaila w spamie.

## Jak działa w kodzie

- `EMAIL_PROVIDER=ses` + `SES_SMTP_USER` i `SES_SMTP_PASS` → `sendEmail()` wysyła przez SMTP SES (`email-smtp.eu-north-1.amazonaws.com:587`, STARTTLS, biblioteka `nodemailer`, bez AWS SDK). Kod: `lib/modules/email/infrastructure/ses-email.transport.ts`. Bez poświadczeń albo bez zmiennej zostaje Resend.
- **Awaryjnie Resend:** gdy SES nie może wysłać (awaria, przepustowość, dzienny limit, konto w piaskownicy, odrzucone poświadczenia), ten sam mail idzie przez Resend. Błędy adresata (zły adres, kod 501/553) są ostateczne. Wymaga `RESEND_API_KEY`.
- Każdy mail dostaje znaczniki SES (`X-SES-MESSAGE-TAGS`: `app=pawelperfect, kind=<rodzaj>, stream=tx|news`) i, jeśli ustawiono `SES_CONFIGURATION_SET`, nagłówek zestawu konfiguracji. Nagłówki `List-Unsubscribe`, `Feedback-ID`, `Auto-Submitted` zostają.
- Aktualizacja Nodemailer 7 → 10 i próba po wdrożeniu: [`NODEMAILER-10.md`](NODEMAILER-10.md).
- Własny tor (`EMAIL_OWN_*`, [`MAIL-OWN-TRANSPORT.md`](MAIL-OWN-TRANSPORT.md)) został usunięty z kodu 2026-12-01; poczta idzie wyłącznie przez SES (awaryjnie Resend).

## Konto AWS

- Region: **Europa (Sztokholm), `eu-north-1`**. Domena `pawelperfect.com` zweryfikowana z DKIM i własnym MAIL FROM (potwierdzenia z 2026-10-06). Piaskownica zdjęta 2026-10-11 (sprawa AWS 179128326000153): **50 000 maili dziennie, 14 na sekundę**. Ustawienia i limity są **per region**: inny region wymaga osobnej weryfikacji domeny i osobnego wniosku.
- Cennik: 0,10 USD za 1000 maili (stara stawka) lub 0,16 USD za 1000 na planie Essentials (nowe konta od 21.07.2026); bez opłaty stałej. Sprawdź w konsoli, który plan ma konto.
- Konto ma domyślnie **listę zawieszeń na poziomie konta** (odbite i zgłoszone jako spam adresy są pomijane przez SES).
- Pilnuj jakości: AWS wszczyna kontrolę konta przy ok. 5% odbić albo 0,1% skarg i zawiesza je przy ok. 10% i 0,5% (progi z dokumentacji AWS, do weryfikacji).

## Zmienne środowiskowe (`app.env`)

| Zmienna | Rola |
|---|---|
| `EMAIL_PROVIDER` | `ses` włącza SES; puste albo `resend` = Resend |
| `SES_SMTP_USER`, `SES_SMTP_PASS` | poświadczenia SMTP SES (sekrety, na serwerku w `app.env` i `/root/.ai-secrets/secrets.env`) |
| `SES_SMTP_HOST`, `SES_SMTP_PORT` | opcjonalnie; domyślnie punkt końcowy Sztokholmu i 587 |
| `SES_CONFIGURATION_SET` | opcjonalnie; nazwa zestawu konfiguracji (zdarzenia SES → SNS) |
| `SES_SNS_TOPIC_ARN` | ARN tematu SNS ze zdarzeniami SES (lista po przecinku dozwolona); **puste = trasa `/api/webhooks/ses` odrzuca wszystko (503)**. To nie sekret, ale wartość z konta AWS |
| `SES_SNS_REGIONS` | opcjonalnie; regiony, z których host `sns.<region>.amazonaws.com` może podpisywać wiadomości; domyślnie `eu-north-1` |
| `EMAIL_FROM` | `Pawel Perfect <no-reply@pawelperfect.com>` (nazwa nadawcy normalnymi literami: wersja „PAWELPERFECT.COM” wielkimi literami to klasyczny sygnał spamu, Hotmail wysyłał takie maile do Junka) |

## Odbicia i skargi: `/api/webhooks/ses`

SES publikuje zdarzenia przez SNS: zestaw konfiguracji (`SES_CONFIGURATION_SET`) → temat SNS → HTTPS `POST https://www.pawelperfect.com/api/webhooks/ses`. Kod: trasa `app/api/webhooks/ses/route.ts`, weryfikacja `lib/modules/email/infrastructure/sns-verifier.ts`, obsługa `lib/modules/email/application/handle-ses-event.use-case.ts`.

- **Każda wiadomość jest weryfikowana przed czymkolwiek:** `TopicArn` musi być na liście `SES_SNS_TOPIC_ARN` (pusta lista = 503, nic nie jest przyjmowane), `SigningCertURL` musi być `https://sns.<region>.amazonaws.com/SimpleNotificationService-<id>.pem` (region z `SES_SNS_REGIONS`, bez portu, danych logowania i zapytania; inny adres nie jest w ogóle pobierany: ochrona przed SSRF), podpis RSA zgodnie z `SignatureVersion` (1 = SHA1, 2 = SHA256) na kanonicznym tekście z dokumentacji AWS, znacznik czasu nie starszy niż 7 dni. Certyfikat jest pobierany bez przekierowań, z limitem czasu i rozmiaru, sprawdzana jest jego ważność, trzymany w pamięci przez godzinę.
- **Potwierdzenie subskrypcji** (`SubscriptionConfirmation`): dopiero po weryfikacji podpisu i tematu, i tylko gdy `SubscribeURL` to host SNS dozwolonego regionu z `Action=ConfirmSubscription` i tym samym `TopicArn`; trasa sama woła ten adres (GET, bez przekierowań). `UnsubscribeConfirmation` jest tylko logowane.
- **Skutki:** trwałe odbicie (`bounceType: Permanent`) i skarga zapisują adres w `EmailSuppression` (małe litery, `source = SES_SNS`, `providerEmailId` = id wiadomości SES) i przesuwają odbiorcę rozsyłki na `BOUNCED`/`COMPLAINED`, tak jak webhook Resend. Odbicie przejściowe lub nieokreślone (`Transient`, `Undetermined`) jest tylko zapisywane w `EmailEvent`, adres nie jest blokowany. Inne zdarzenia (Send, Delivery, Open, ...) są przyjmowane (200) i pomijane. Maile z innym znacznikiem `app` niż `pawelperfect` są pomijane.
- **Idempotencja:** jedna wiadomość SNS (`MessageId`) = jeden wpis `EmailEvent`; powtórka odpowiada 200 `duplicate: true`. Błąd bazy albo brak certyfikatu = 5xx, więc SNS ponawia. W `EmailEvent` trafiają tylko identyfikatory, nigdy adresy.
- Trasa jest publiczna (`/api/webhooks/*` jest poza bramką sesji i poza ochroną CSRF z `middleware.ts`, jak webhooki Stripe i Resend), ma limit 600 żądań na minutę z jednego IP i 256 KB ciała.

### Krok dla właściciela (nie wykonany): podłączenie SNS

Kod nic nie robi, dopóki nie ma tematu i zmiennej. Po wdrożeniu kodu, w konsoli AWS, region **`eu-north-1`**:

1. **SNS → Topics → Create topic**, typ *Standard*, np. `pawelperfect-ses-events`. Skopiować ARN tematu.
2. Na serwerku dopisać do `app.env` `SES_SNS_TOPIC_ARN=<ARN z punktu 1>` (bez cudzysłowów) i odtworzyć kontener `app`. Bez tego trasa odpowiada 503 i SNS nie potwierdzi subskrypcji.
3. **SNS → temat → Create subscription**: protokół *HTTPS*, endpoint `https://www.pawelperfect.com/api/webhooks/ses`, bez *raw message delivery*. Aplikacja potwierdzi subskrypcję sama; po chwili status ma być *Confirmed* (w logu `[ses-events] Subscription confirmed`).
4. **SES → Configuration sets**: zestaw (np. `pawelperfect-default`) → *Event destinations* → *Add destination*: typy zdarzeń **Hard bounces** (Bounce) i **Complaints**, cel *Amazon SNS*, temat z punktu 1. Nazwę zestawu wpisać do `app.env` jako `SES_CONFIGURATION_SET` (jeśli jeszcze jej nie ma), żeby każdy mail go wskazywał. Alternatywa bez zestawu: *Verified identities → pawelperfect.com → Notifications* (Bounce, Complaint → ten sam temat).
5. Test: mail na adres symulatora SES `bounce@simulator.amazonses.com` i `complaint@simulator.amazonses.com` (nie psuje reputacji); w bazie pojawia się wiersz `EmailSuppression` z `source = SES_SNS`, w logu `[ses-events] Suppression recorded`. Potem te dwa adresy można zostawić w tabeli (nikt na nie nie pisze).

Do tego czasu odbite adresy chroni tylko lista zawieszeń konta SES, a `EmailSuppression` w naszej bazie o nich nie wie.

## Test dostarczalności

1. Mail do skrzynki, którą da się odczytać w całości: w nagłówkach (`Authentication-Results`) mają być `spf=pass`, `dkim=pass`, `dmarc=pass`.
2. Maile do świeżych skrzynek u odbiorców problematycznych (Outlook/Hotmail, Gmail, Yahoo, WP, O2): sprawdzić, czy trafiają do skrzynki odbiorczej, czy do spamu. Skrzynki testowe, które już widziały nasze wcześniejsze maile, nie nadają się (są oznaczone).
3. Wyniki zapisać w [`MAIL-LAB.md`](MAIL-LAB.md).

## Wyniki testów 2026-10-11 (po przełączeniu)

Mail przez prawdziwą ścieżkę produkcyjną (`sendEmail()` z środowiskiem produkcji):

- **Gmail** (`pawel.perfect@gmail.com`): skrzynka odbiorcza (kategoria Aktualizacje), nie spam. Nagłówki: `spf=pass` (ścieżka zwrotna `bounce.pawelperfect.com`), `dkim=pass` (podpis domeny `pawelperfect.com`, zgodny z nadawcą, i drugi z `amazonses.com`), `dmarc=pass` (rekord DMARC ma dziś `p=none`).
- **Newsletter** (nadawca `newsletter@news.pawelperfect.com`, z `List-Unsubscribe`): SES przyjmuje poddomenę, Gmail: skrzynka odbiorcza.
- **mail-tester.com: 9,1/10.** W pełni uwierzytelniony, adres IP wysyłki na białej liście Mailspike, bez czarnych list i błędnych linków. **Jedyna kara: `FROM_FMBLA_NEWDOM14`, „domena nadawcy zarejestrowana w ostatnich 7–14 dniach”.**

**Wniosek:** dostarczalność u Hotmaila (Microsoft) najpewniej psuł nie dostawca, tylko **wiek domeny** (u wszystkich trzech dostawców wynik był ten sam) oraz wcześniej nazwa nadawcy wielkimi literami („PAWELPERFECT.COM”). Wiek domeny mija z czasem i z historią dobrej wysyłki; żaden dostawca tego nie obejdzie. Czego nie wiemy: faktycznego umieszczenia w skrzynce Outlooka/Hotmaila (do sprawdzenia na świeżych skrzynkach, patrz wyżej).

Uwaga: SES nadpisuje nagłówek `Feedback-ID` własnym (`...:AmazonSES`), więc nasz podział na rodzaje maili w Gmail Postmaster Tools nie obowiązuje; do podziału służą znaczniki SES (`X-SES-MESSAGE-TAGS`).

## Hotmail/Outlook: testy na świeżych skrzynkach (2026-10-11)

Dwie nowe skrzynki outlook.com, nietykane (bez „nie spam”, bez przenoszenia). Nadawca `no-reply@pawelperfect.com` przez SES, uwierzytelnianie w pełni `pass` (SPF, DKIM zgodny z nadawcą, DMARC, `compauth=pass`).

| Mail (pierwszy kontakt) | Skrzynka 1 | Skrzynka 2 |
|---|---|---|
| powitanie | Odebrane (SCL 1) | Odebrane |
| potwierdzenie adresu, z tokenem | Junk (SCL 5, doręczenie SCL 6) | Junk |
| reset hasła | Junk | Junk |
| newsletter (nadawca `news.`, z wypisem) | Junk | Junk |

Na skrzynce 2 cztery warianty potwierdzenia (bez ukrytego tekstu, dłuższa treść, sam tekst, inny temat): wszystkie Junk.

**Czytanie nagłówków Microsoftu:** `X-MS-Exchange-Organization-SCL` to ocena filtra (od 5 w górę = Junk), `X-Message-Delivery: ...;D=1|2;...;SCL=n` (base64) to wynik doręczenia (D=1 Odebrane, D=2 Junk), `X-Microsoft-Antispam: BCL:0` = nie poczta masowa. Konsumencki Outlook nie pokazuje `X-Forefront-Antispam-Report`, więc kategorii (spam/phishing) nie widać. Oznaczenie „nie spam” nie zmienia oceny filtra (SCL w nagłówku zostaje), tylko wynik doręczenia dla tej skrzynki: **skrzynka po takim oznaczeniu jest do testów „skażona”**.

Wnioski i czego NIE wiemy:

- Link z tokenem **nie** jest przyczyną: potwierdzenie z linkiem na stronę główną też dostało SCL 5.
- Same zmiany: ukryty tekst, długość treści, tylko tekst, temat: bez efektu w teście.
- Powitanie przechodzi dwa razy z rzędu na świeżych skrzynkach. Potwierdzenie, reset i newsletter nie. Filtr wygląda na reagujący na **rodzaj wiadomości** (potwierdzenie konta, reset hasła, poczta masowa) u nadawcy z krótką historią, a domena ma ok. 2 tygodnie (mail-tester: `FROM_FMBLA_NEWDOM14`).
- Runda 2 na tej samej skrzynce (powitanie plus po jednej zmianie, 6 maili co 70 s): przeszło **tylko** powitanie wysłane jako ostatnie z nadawcy newslettera; powitanie z głównego nadawcy wysłane 6 minut wcześniej (Q1, 14:04:30 UTC) już nie. **Uwaga: obie rundy nałożyły się w czasie** (runda 2 ruszyła przed końcem rundy 1), więc Q1 poszło po siedmiu mailach z rundy 1 w ciągu trzech minut, a Q6 po trzynastu w dziewięć; to nie była izolowana próba. Powitanie z głównego nadawcy przeszło jako 2. mail (14:01:46), a jako 8. już nie. Czyli wynik zależy też od **stanu skrzynki/nadawcy po kilku wcześniejszych wiadomościach w Junku** (albo od tempa: kilkanaście maili w kilka minut do jednej nowej skrzynki); kolejne próby na tej samej skrzynce nie są porównywalne ze świeżą. Jedna skrzynka na jedną próbę, z odstępem godzin, to jedyny czysty test.
- Skutek uboczny testów: kilkadziesiąt maili z nowej domeny do skrzynek Microsoftu, w większości w Junku. Nie ma powodu do niepokoju przy takiej skali, ale **nie ma sensu dalej testować na ślepo**.

Co robić:

1. Zrobić przerwę w testach do Microsoftu na kilka dni; domena dojrzewa (próg „30 dni” kończy się ok. połowy listopada).
2. Prawdziwe zaangażowanie poprawia reputację bardziej niż zmiany w nagłówkach: kilku znajomych z kontami Outlook zakłada konto na stronie, czyta maile i oznacza „to nie jest wiadomość-śmieć”.
3. Strona i tak podpowiada po rejestracji, żeby zajrzeć do Spamu (`CheckInboxView`). Rozważyć: rejestracja bez przymusu potwierdzenia adresu przed pierwszym wejściem (decyzja produktowa, osobno), logowanie przez Google jako główna ścieżka.
4. Nie zmieniać DMARC z `p=none` bez potrzeby (ryzyko dla poczty z forwardów).

## Cofnięcie

Usunięcie `EMAIL_PROVIDER` (albo wartość `resend`) z `app.env` i odtworzenie kontenera `app`: całość wraca na Resend, bez zmian w kodzie. Poprzednia wartość `EMAIL_FROM` jest w kopii `app.env.bak-pre-ses-*` na serwerku.
