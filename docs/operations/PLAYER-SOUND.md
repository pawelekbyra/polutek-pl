# Dźwięk w odtwarzaczu i przycisk logo (stan 2026-12-29)

## Co robi odtwarzacz

- **Pamięć wyboru** (`app/components/player/sound-preference.ts`, `localStorage`, klucz `polutek:player-sound`): `muted` (`true` = widz sam wyciszył, `false` = widz słyszał dźwięk i go zostawił, brak = jeszcze nie wybierał) oraz `volume` ustawiona suwakiem lub strzałkami. Zapisują to tylko działania widza: przycisk wyciszenia, klawisz "m", przycisk "Włącz dźwięk", suwak, wybór filmu z playlisty. Wyciszony start wymuszony przez przeglądarkę nigdy nic nie zapisuje.
- **Nic nie startuje wyciszone samo** (decyzja właściciela 2026-12-29): po wejściu na stronę i po przeładowaniu film czeka na przycisk „Oglądaj” (`player/PlayerScreens.tsx`), więc każdy start następuje po geście i ma dźwięk. Film kliknięty na liście rusza od razu z dźwiękiem. Gdy przeglądarka mimo to odmówi (`onAutoPlayFail` albo odrzucone `play()`), wraca ekran z przyciskiem.
- **Widz, który wyciszył sam**: zostaje wyciszony po przeładowaniu, w nowej karcie i przy kolejnych odwiedzinach.
- Prędkość (0,5-2x) i jakość zmienia się w menu „Ustawienia” (`player/PlayerSettingsMenu.tsx`, wybór w `localStorage`). Skróty prędkości Vidstack (`<` i `>`) zostają wyłączone: menu jest jedynym miejscem zmiany (skróty zmieniałyby prędkość po cichu i schodziły do 0,25x); nie ma konfliktu klawiszy z dźwiękiem (`m`, strzałki).

## Zasady przeglądarek

Dźwięk bez gestu widza przeglądarki w większości blokują (Chrome, Safari, Firefox; na iOS zawsze). Dlatego po wejściu na stronę jest przycisk, a nie autostart. Na iOS liczy się `play()` wywołane w samym naciśnięciu: przycisk woła je na elemencie `<video>`, jeśli ma już strumień, inaczej odtwarzacz startuje w `onCanPlay`. Czego nie zweryfikowano na prawdziwych telefonach: tego startu w Safari przy wolnym łączu (testy podstawiają zdarzenia Vidstack).

Źródła: Chrome Autoplay policy (developer.chrome.com/blog/autoplay), MDN Autoplay guide (developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay), WebKit "New <video> Policies for iOS" (webkit.org/blog/6784).

## Logo w górnym pasku

`app/components/BrandHomeLink.tsx`: prawdziwy `<a href>` (next/link) do `getLocalizedHref(język, "home")` (`/` po polsku, `/en` po angielsku), z etykietą "pawelperfect.com, strona główna" / "home page". Na stronie głównej (`Navbar isHome`, ustawiane w `HomeExperience`) zwykły klik przewija na górę (płynnie, a przy `prefers-reduced-motion` bez animacji) zamiast nawigować: strona główna jest `force-dynamic`, więc nawet nawigacja do tego samego adresu renderuje ją od nowa na serwerze i pokazuje ekran ładowania. Klik z Ctrl/Cmd/Shift lub środkowym przyciskiem zostaje przeglądarce. Preloader i bramka nie są ruszane.
