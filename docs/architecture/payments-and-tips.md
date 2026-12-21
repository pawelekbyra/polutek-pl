# Napiwki i płatności (Stripe)

Stan 2026-10-05, profil produktu zaktualizowany 2026-11-30 ([`../operations/DECYZJE-PRODUKTOWE.md`](../operations/DECYZJE-PRODUKTOWE.md)). Premium jest płatnym produktem (sekcja „Płatności strefy patrona” niżej); napiwek jest dobrowolny, **tylko dla posiadaczy aktywnego Premium** (sprawdzane także po stronie serwera od #2144: 403 `PREMIUM_REQUIRED`), niczego nie odblokowuje, a ewidencja wspierających jest prywatna. Bez sprzedaży cudzych treści i bez wypłat.
Źródło prawdy o nazwach: kod (`lib/modules/payments/`, `lib/modules/patron/`, `app/components/support/`). Audyt płatności: `../audit/2026-10-05/audit-payments.md`.

## Ewidencja wspierających (`PatronGrant`)

- Tabela `PatronGrant` jest jedynym źródłem informacji, że ktoś wspierał. **Nigdy nie decyduje o dostępie do filmów** (patrz `CLAUDE.md` §4.4).
  Nie wolno wprowadzać z powrotem `PatronGrant`/`getPatronStatus()` do `checkVideoAccess()` bez wyraźnej decyzji właściciela (dostęp Premium to osobny karnet, nie `PatronGrant`).
- Decyzja 2026-10-03 „wpłacił = patron”: każda udana wpłata oznacza płacącego (bez progu kwoty); wystarczy jeden aktywny grant `STRIPE_TIP` na użytkownika.
  Zwrot lub spór jednej wpłaty zdejmuje oznaczenie tylko wtedy, gdy nie zostaje żadna inna opłacona, w pełni niezwrócona wpłata (`lib/modules/payments/application/supporter-grant.ts`).
  Granty `ADMIN`/`LEGACY`/`MIGRATION` nigdy nie są tam odbierane. Odebranie zapisuje `revokedAt`/`revokeReason`/`revokedById`, nigdy nie zmienia `reason` grantu.
- Decyzja 2026-10-04: wpłata nie daje **żadnej** publicznej korzyści, nawet plakietki. Status wspierającego widzi tylko administrator (płacący widzi podziękowanie po własnej wpłacie).
  Nie umieszczaj go w publicznych DTO, `/api/user/profile`, układzie sidebara ani w tekstach UI. Odczyty administracyjne używają `patronGrants: { some: { revokedAt: null } }`.
- Pól `User.isPatron`, `User.patronSince`, `User.patronSource` nie ma (migracja `20260630000000_remove_legacy_user_patron_cache`). Nie zapisuj ani nie czytaj statusu z tabeli `User`.
  `recalculatePatronStatus()` to czysty odczyt. Pola DTO o nazwie `isPatron` mogą być tylko wyliczone z grantów albo roli.

## Cykl życia płatności

```
okno napiwku, krok kwoty -> POST /api/checkout/create-intent
  -> jedno Payment(PENDING) + jeden PaymentIntent na próbę (requestId klienta w sessionStorage;
     zmiana kwoty/waluty AKTUALIZUJE ten intent, nie otwiera nowego)
potwierdzenie w Stripe.js -> płatność udana w Stripe
  -> fulfillPayment(), z tego, co przyjdzie pierwsze (wszystko powtarzalne bez szkody):
       webhook payment_intent.succeeded | GET /api/payments/[id] (szybka ścieżka) | cron stripe-reconciliation
       -> CAS PENDING|FAILED|CANCELED -> SUCCEEDED (źródłem prawdy jest `succeeded` w Stripe ze sprawdzoną kwotą, walutą, intentem i użytkownikiem)
       -> znacznik wspierającego (PatronGrant STRIPE_TIP), jeśli nie ma aktywnego
       -> po zatwierdzeniu transakcji: e-mail z podziękowaniem i powiadomienie (nigdy wewnątrz transakcji)
```

- `fulfillPayment()` (`lib/modules/payments/application/fulfill-payment.use-case.ts`) jest idempotentne. Zawsze go używaj; nigdy ręcznych `updateMany({ status: 'SUCCEEDED' })`.
- `payment_intent.payment_failed` to jedna nieudana **próba**: płatność zostaje `PENDING` (intent wraca do `requires_payment_method`, kolejna próba może się udać).
  Nieopłacone napiwki zamyka cron uzgadniania po 24 h (intent anulowany w Stripe, wiersz `CANCELED`); `?scope=recover` sprawdza też `FAILED`/`CANCELED`.
- Webhook (`handleStripeWebhook`) weryfikuje podpis na surowym ciele (`Stripe.webhooks.constructEvent`), loguje każde przyjęte i odrzucone zdarzenie (tylko id i typy), ignoruje zdarzenia z innym `livemode`
  niż klucz oraz `succeeded` bez `metadata.paymentId` (200), a kod inny niż 2xx zwraca tylko gdy Stripe ma ponowić. Spory rozstrzyga się po aktualnym statusie z Stripe (zdarzenia mogą przyjść w złej kolejności).
  Zwroty administratora mają klucz idempotencji i zawsze trafiają do audytu.
- **Zwroty i spory są szeregowane blokadą wiersza `Payment`** (`lockPaymentRow`, `SELECT … FOR UPDATE`) w `handleRefund`, `handleDispute` i `sync-refunds`; stan jest czytany ponownie po blokadzie.
  Przegrany spór (`CHARGEBACK_LOST`) zdejmuje z `UserPaymentTotal` całą niezwróconą część płatności, więc późniejszy zwrot zapisuje tylko kwotę zwrotu i nie odejmuje drugi raz (suma nie zależy od kolejności zdarzeń).
  Spór wygrany na płatności zwróconej w czasie sporu w całości kończy się statusem `REFUNDED` (wcześniej `PARTIALLY_REFUNDED`).
- **Spory a dostęp Premium (DP01, 2026-11-25):** płatność Premium w statusie `DISPUTED` (spór otwarty) albo `CHARGEBACK_LOST` (przegrany) nie daje dostępu ani plakietki VIP;
  dostęp jest liczony z aktualnego statusu (`readEffectivePass` w strefie patrona), więc wygrany spór (powrót do `SUCCEEDED`) przywraca go bez ręcznej pracy.
  Przegrany spór dodatkowo zdejmuje okres tej wpłaty z zapisanego dostępu (`revokePatronAccessForPayment`, jak pełny zwrot). Zwrot częściowy dostępu nie zmienia. Szczegóły: `patron-zone.md`.
  Testy: `tests/postgres/payments.pg.test.ts`, `tests/postgres/premium-pass-disputes.pg.test.ts`; test ręczny w Stripe test-mode: `../operations/PAYMENTS-REFUND-DISPUTE-TEST-PLAN.md`.
- **Szybka ścieżka powrotu:** `getOwnedPaymentStatus()` (`GET /api/payments/[paymentId]`) dla własnej, nadal `PENDING` płatności z `stripeIntentId` pyta Stripe i przy `succeeded` woła `fulfillPayment()`;
  sprawdza też wiersze `FAILED`/`CANCELED`. Błąd Stripe/sieci jest połykany (wraca zwykłe odpytywanie): to najlepszy wysiłek, nie nowe źródło prawdy.
  Kasa Premium pyta ją co 1 s zaraz po wyniku Stripe.js i po sukcesie odświeża całą stronę bez przeładowania (`patron-zone.md`, „Premium od razu po płatności”).
- **Komunikat na stronie powrotu ufa sygnałowi Stripe.** `useCheckoutFlow` czyta `redirect_status`: `succeeded` (lub brak przy zwykłej karcie) pokazuje pełne podziękowanie od razu, `failed` ekran porażki,
  `pending`/`processing` neutralny ekran przetwarzania. Pętla uzgadniania tylko **podnosi** ekran przetwarzania do sukcesu, nigdy nie cofa pokazanego sukcesu; do UI nie trafia surowy enum ani żargon „webhook”.
  Zamknięcie ekranu sukcesu robi pełne `window.location` do czystego adresu (nie `router.replace`), żeby wszystkie powierzchnie renderowane na serwerze wróciły świeże.

## Napiwki wyłączone (od 2026-12-10, decyzja właściciela)

Powód: napiwek idzie na kluczach **live**, dane sprzedawcy są fikcyjne (zera), Regulamin nie obejmuje napiwków, a każde konto
może dostać testowe Premium i potem zapłacić prawdziwy napiwek. Premium w trybie testowym działa bez zmian; kluczy Stripe nie usunięto.

Dwie niezależne blokady:

1. **Kod:** `resolveTips()` w `lib/payments/tips-availability.ts` (403 `TIPS_DISABLED` w `create-intent` i w `createCheckoutIntent`
   dla wszystkiego poza `purpose: premium_pass`). Bez pozwolenia nie ma przycisku „Napiwkuj” ani bramki (także `?support=1`
   i powrót ze Stripe); posiadacz Premium widzi nieklikalne „Masz Premium”. Webhook, cron i `GET /api/payments/[id]` działają jak dotąd.
2. **Cloudflare (strefa `pawelperfect.com`, reguła WAF custom, akcja Block):** opis zaczyna się od „tips off 2026-12-10”,
   wyrażenie `lower(url_decode(http.request.uri.path)) contains "create-intent"`. Działa niezależnie od wdrożonej wersji
   (także po rollbacku). Kopia reguł sprzed zmiany i polecenie cofnięcia na serwerze:
   `/root/.ai-secrets/cloudflare-backup/waf-tips-off-ROLLBACK.txt`.

**Włączenie z powrotem** (tylko na wyraźną zgodę właściciela, gdy rusza prawdziwa sprzedaż):

1. Warunki jak dla sprzedaży live: Regulamin obejmuje napiwki, prawdziwe `NEXT_PUBLIC_SELLER_NIP` i `NEXT_PUBLIC_SELLER_KRS`
   (`build.env`, nowy obraz).
2. W `app.env`: `PLATFORM_GATE_SALES=on` (otwiera też sprzedaż Premium na kluczach live, jeśli takie są ustawione) i `TIPS_ENABLED=on`;
   restart aplikacji.
3. Usuń regułę „tips off 2026-12-10” w Cloudflare (Security rules) albo poleceniem z pliku cofnięcia; pozostałych reguł nie ruszaj.
4. Sprawdź: niezalogowany `POST /api/checkout/create-intent` daje 401 z aplikacji (nie stronę blokady 403).

## Bramka napiwkowa (po włączeniu: dla posiadaczy aktywnego Premium)

Widz z aktywnym własnym karnetem Premium widzi w Hero „Napiwkuj” („Tip The Guy”) i może otworzyć bramkę przez `polutek:open-support`; pozostali widzą „Kup se Premium” i kasę strefy patrona (`patron-zone.md`). Stan jest renderowany po stronie serwera, a `ChannelHome` ponownie sprawdza go przed otwarciem. `?support=1` i powrót ze Stripe otwierają okno tylko dla aktywnego posiadacza. Napiwek jest dobrowolny i niczego nie odblokowuje. `SupportModal` pokazuje, że płatność obsługuje Stripe; Stripe.js ładuje się leniwie.

„Bramka napiwkowa” w playliście (`SidebarTipGate`) to osobna biała karta pod panelem playlisty (na desktopie w kolumnie pod `aside`, na mobile pod listą), widoczna dla każdego aktywnego Premium, także gdy napiwki są wyłączone. Karta nie ma własnej zgody ani linii prawnej. Przy `tipsEnabled=false` (flaga z serwera, `resolveTips().enabled`) kliknięcie nie otwiera `SupportModal` ani nie woła serwera, tylko pokazuje spokojną informację „Napiwki ruszą wraz ze startem sprzedaży.”; płatności nadal blokuje serwer (`TIPS_DISABLED`, `PREMIUM_REQUIRED`). Przy włączonych napiwkach wpisana kwota otwiera `SupportModal` z presetem (`use-tip-gate-start.ts`): okno zaczyna od kroku „Odbiorca” z wymaganym checkboxem Regulaminu i Polityki prywatności (wersja zgody trafia na serwer w `acceptedTermsVersion`), po zgodzie pomija disclaimer i krok kwoty i od razu tworzy płatność; odmowa serwera otwiera krok „Kwota”. Bez zgody płatność nie powstaje.

`app/components/channel/SupportModal.tsx` (+ `app/components/support/*`), otwierane zdarzeniem `polutek:open-support`, obsługiwane w `ChannelHome` (tylko gdy serwer przyjmuje napiwki: prop `tipsEnabled` z `HomeExperience`); dostęp jest ponownie sprawdzany po stronie serwera: `POST /api/checkout/create-intent` odpowiada 403 `PREMIUM_REQUIRED`, gdy konto nie ma aktywnego Premium (`viewerPassState`).
Niezalogowany najpierw dostaje okno logowania. `ChannelHome` otwiera je posiadaczowi aktywnego karnetu także przy wejściu na `?support=1` (parametr jest usuwany po otwarciu) i po powrocie ze Stripe (`?success=true&payment_id=...`, krok podziękowania; `UrlMask` zachowuje te parametry do tego czasu).
Montowane tylko, gdy otwarte; Stripe.js ładuje się leniwie stamtąd (`lib/payments/stripe-browser.ts`, `@stripe/stripe-js/pure`). **Nigdy nie dodawaj `loadStripe()` na poziomie modułu.**

Kroki (`STEPS`): adresat (pole zgody na Regulamin/Politykę; zgoda trafia na serwer przy `create-intent`: `recordTermsAcceptance`) → zastrzeżenie („napiwek niczego nie odblokowuje”) → kwota (waluta z `detectDefaultCurrency`,
dowolna kwota, minimum z `/api/payment-settings`) → metoda → formularz metody → podziękowanie. Krok kwoty tworzy lub aktualizuje PaymentIntent próby; kafelki metod pochodzą z jego `payment_method_types`
(`getTipMethodTiles()`) plus Apple Pay / Google Pay, gdy urządzenie je ma, oraz makieta „Crypto”, która nie pobiera pieniędzy. Każda metoda potwierdza ten sam intent własnym wywołaniem Stripe.js
(`TipPayStep.tsx`: BLIK, P24, karta, portfele przez `ExpressCheckoutElement`, reszta przez `PaymentElement`); ref chroni przed podwójnym potwierdzeniem.
Opis intentu buduje serwer (`tipIntentDescription()`), nigdy klient. Kod klienta używa `APP_NAME`, nie `MAIN_CREATOR_NAME` (to nie zmienna `NEXT_PUBLIC_`). Okno („Bramka Napiwkowa”) jest rysowane w ramie kasy Premium: ten sam wysuwany panel (pełny ekran na telefonie), tokeny `--pass-*` z `premium-pass.module.css`, kropki kroków (`PassStepDots`), przyklejony dół z przyciskiem i linkami „Regulamin | Polityka prywatności”, rząd zaufania SSL z logami BLIK/VISA/Mastercard (`PassTrustRow`), kłódka przy przyciskach płatności, karta „Odbiorca napiwku” (`PassPartyCard`, ta sama co karta sprzedawcy w kasie). Skaluje się z wysokością okna przez `--pass-ramp`. Teksty bramki nie mówią o sprzedawcy ani zakupie (to dobrowolny napiwek). Elementy specyficzne dla bramki: `app/components/support/TipGateParts.tsx`.
Regulamin i Polityka otwierają się w arkuszu prawnym (`LegalSheet`) nad oknem.

**Jedno minimum na walutę.** `PaymentCurrencySetting.minAmountMinor` (panel: Ustawienia → Płatności) to minimum pokazywane w oknie i egzekwowane na serwerze (`getPaymentCurrencyLimits()`, `GET /api/payment-settings` → `{ limits }`).
Kolumny `patronThresholdMinor` (martwa) i `patronBoxMinMinor` (liczy się jako max(min, boxMin) do następnego zapisu w panelu) mają zniknąć w migracji czyszczącej.

## Pasek zbiórki

Opis i źródło danych (liczy wszystkie udane napiwki kanału): `premieres-and-fundraising.md`.

## Klucze Stripe: Premium a napiwek (stan faktyczny 2026-12-02)

**Od 2026-12-10 napiwki są wyłączone** (wyżej, „Napiwki wyłączone”); poniższy opis dotyczy kluczy i stanu po włączeniu.

Na produkcji działają **dwa zestawy kluczy naraz** (wybór w `lib/payments/stripe-key-sets.ts`; opis zestawu premium:
[`patron-zone.md`](patron-zone.md), „Osobne klucze Stripe dla kasy premium”):

| Co | Zestaw | Tryb na produkcji | Pieniądze |
|---|---|---|---|
| Napiwek (`SupportModal`, `POST /api/checkout/create-intent`) | `STRIPE_*` | **live** (`sk_live_`) | prawdziwe |
| Premium (kasa strefy patrona) | `PREMIUM_PASS_STRIPE_*` (kompletny zestaw ma pierwszeństwo przed `STRIPE_*`) | **testowy** (`sk_test_`), `PREMIUM_PASS_PAYMENTS=stripe`, widoczność `all` | żadne (karty testowe Stripe) |

Jak to się łączy:

- **Napiwek wymaga aktywnego Premium** (UI i serwer: `viewerPassState` w `create-intent`, 403 `PREMIUM_REQUIRED`).
- **Premium kupiony kartą testową jest „aktywny” tak samo jak opłacony naprawdę.** `viewerPassState` patrzy na zapis
  `xp.premium_pass:<userId>` i status płatności, nie na tryb klucza. Skutek: na produkcji każdy, kto przejdzie testową kasę
  Premium, widzi „Napiwkuj”, a napiwek idzie już na kluczach **live**, czyli pobiera prawdziwe pieniądze z prawdziwej karty.
  To świadomy stan przed startem (DECYZJE-PRODUKTOWE.md, profil produktu); zmiana reguły to decyzja właściciela.
- Webhook rozróżnia zestawy (dwa sekrety, kontrola `livemode`), więc zdarzenie testowe nigdy nie domknie napiwku i odwrotnie.
- Przejście Premium na klucze live: nie przed 1.01.2027 i tylko na zgodę właściciela (warunki: `DECYZJE-PRODUKTOWE.md`).
  Wtedy zestaw `PREMIUM_PASS_STRIPE_*` usuwa się albo ustawia na live i oba produkty idą na prawdziwych kluczach.

**Jak przetestować napiwek bez prawdziwych pieniędzy.** Na produkcji się nie da: napiwek zawsze idzie na `STRIPE_*` (live),
a osobnego testowego zestawu dla napiwków nie ma. Drogi:

0. Lokalnie i w testach napiwek trzeba najpierw włączyć (`TIPS_ENABLED=on`, `PLATFORM_GATE_SALES=on`, testowe numery sprzedawcy; testy: `tests/helpers/enable-tips.ts`).
1. **Automatycznie:** `tests/unit/modules/payments/checkout-route.test.ts` i `tests/postgres/tip-premium-gate.pg.test.ts`
   (403 `PREMIUM_REQUIRED` bez aktywnego Premium), `tests/postgres/payments.pg.test.ts` (cykl płatności); uruchamia je
   lokalne CI ([`../operations/LOCAL-CI.md`](../operations/LOCAL-CI.md)).
2. **Ręcznie, lokalnie** ([Uruchomienie lokalne](../README.md#uruchomienie-lokalne)): w `.env` **testowe** `STRIPE_SECRET_KEY`,
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` (np. z `stripe listen --forward-to localhost:3000/api/webhooks/stripe`),
   `PREMIUM_PASS_EXPERIMENT=all`, `PREMIUM_PASS_VIDEO_SLUGS=<slug filmu z lokalnej bazy>` i `PREMIUM_PASS_PAYMENTS=stripe`,
   bez zestawu `PREMIUM_PASS_STRIPE_*` (wtedy oba produkty idą na tych samych kluczach testowych).
   Kup Premium kartą testową, potem „Napiwkuj” i zapłać kartą testową; sprawdź wiersz `Payment` (`SUCCEEDED`) i `PatronGrant`.
3. **Na produkcji** tylko obserwacja: pierwszy żywy napiwek (prawdziwa, mała kwota, na zgodę właściciela, bo rusza pieniądze)
   i jego webhook z kodem 200; zwrot z panelu (DP03: logowanie z ostatnich 10 minut).

## Płatności strefy patrona

Za przełącznikiem `PREMIUM_PASS_PAYMENTS=stripe` (domyślnie `demo`, bez pieniędzy) ten sam stos obsługuje też prawdziwą płatność za dostęp do strefy patrona: `createCheckoutIntent({ purpose: "premium_pass" })`, ten sam webhook,
szybka ścieżka i cron. Płatność ma `metadata.purpose = "premium_pass"` (wiersz `Payment` i PaymentIntent). `fulfillPayment()` dla niej zamiast znacznika wspierającego i maila napiwkowego przyznaje dostęp
(`AppSetting xp.premium_pass:<userId>`, w tej samej transakcji), pełny zwrot zdejmuje jej okres (30 dni albo 3 miesiące), spór otwarty go zawiesza, przegrany odbiera, a pasek zbiórki jej nie liczy (to sprzedaż, nie napiwek). Pełny opis, limity i włączanie: `patron-zone.md`; braki przed prawdziwą sprzedażą: `patron-zone-audit.md`.
