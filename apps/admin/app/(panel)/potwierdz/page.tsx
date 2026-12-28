import type { Metadata } from "next";
import { StepUpCard } from "@admin/components/auth/step-up-card";
import { Card, PageHead } from "@admin/components/ui";
import { requireAdmin } from "@admin/lib/auth/guard";
import { safeNextPath } from "@admin/lib/auth/session-rules";
import { ACCESS_LOGOUT_PATH, ADMIN_ACCESS_MAX_AGE_SECONDS, ADMIN_ACCESS_MONEY_MAX_AGE_SECONDS } from "@admin/lib/config";

export const metadata: Metadata = { title: "Potwierdź tożsamość" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function StepUpPage({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null);
  const viewer = await requireAdmin(`/potwierdz?next=${encodeURIComponent(next)}`);
  if (viewer.authMode === "access") {
    // Access mode: no passkey or TOTP. Money operations (DP03/DP04) need a Cloudflare login from the last 10 minutes.
    const minutes = ADMIN_ACCESS_MONEY_MAX_AGE_SECONDS / 60;
    const secondsLeft = viewer.moneySecondsLeft ?? 0;
    return (
      <>
        <PageHead title="Ponowne logowanie" lede={`Operacje na pieniądzach (zwrot, zmiana płatności) wymagają logowania z ostatnich ${minutes} minut. Rozsyłka, eksport i usuwanie działają przez cały czas sesji (${ADMIN_ACCESS_MAX_AGE_SECONDS / 3600} godzin od logowania).`} />
        <div className="soon">
          <Card id="h-stepup" title={secondsLeft > 0 ? "Logowanie jest aktualne" : "Zaloguj się ponownie"} sub="Panel nie używa kluczy dostępu ani TOTP: logowanie to kod z e-maila od Cloudflare Access.">
            {secondsLeft > 0 ? (
              <p>Jesteś zalogowany jako <strong>{viewer.email}</strong>; logowanie jest ważne dla operacji na pieniądzach jeszcze {Math.ceil(secondsLeft / 60)} min. <a href={next}>Wróć do poprzedniego ekranu</a>.</p>
            ) : (
              <p>Wyloguj się z Cloudflare i wejdź na panel jeszcze raz: <a className="btn btn-primary" href={ACCESS_LOGOUT_PATH}>Zaloguj ponownie</a></p>
            )}
          </Card>
        </div>
      </>
    );
  }
  return (
    <>
      <PageHead title="Potwierdź tożsamość" lede="Przed operacją, której nie da się cofnąć (zwrot, rozsyłka, eksport danych osobowych), panel prosi o ponowne potwierdzenie. Ważne 10 minut." />
      <div className="soon">
        <Card id="h-stepup" title="Jak potwierdzić" sub="Każda próba trafia do dziennika logowań panelu.">
          <StepUpCard next={next} secondsLeft={viewer.stepUpSecondsLeft} />
        </Card>
      </div>
    </>
  );
}
