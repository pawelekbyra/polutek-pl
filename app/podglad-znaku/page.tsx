import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildWatermarkPreview, isWatermarkPreviewKey } from "@/lib/modules/playback";
import { WatermarkPreviewPlayer } from "./WatermarkPreviewPlayer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Podgląd znaku wodnego",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

type Props = { searchParams?: Promise<{ k?: string }> };

/**
 * Temporary owner preview: the burned-in POLUTEK.COM watermark on existing videos, next to the version that plays
 * today (lib/modules/playback/application/watermark-preview.ts, docs/operations/WATERMARK-BACKFILL.md).
 * Needs a signed-in session (middleware) and the preview key (?k=); anything else is a plain 404.
 */
export default async function WatermarkPreviewPage({ searchParams }: Props) {
  const params = (await searchParams) ?? {};
  if (!isWatermarkPreviewKey(typeof params.k === "string" ? params.k : undefined)) notFound();
  const items = buildWatermarkPreview();
  if (!items) notFound();
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 text-[var(--chan-ink,#111)]">
      <h1 className="text-2xl font-semibold">Podgląd znaku wodnego POLUTEK.COM</h1>
      <p className="mt-2 text-sm opacity-80">
        Prawdziwe filmy z serwisu, zakodowane ponownie ze znakiem do osobnej, próbnej wersji (te, które widzą widzowie, są bez zmian).
        Przełącznik „bez znaku / ze znakiem” zmienia wersję w tym samym miejscu filmu. Jakość wybierz ręcznie (240p–1080p), sprawdź też pełny ekran i telefon.
        Linki w tej stronie są ważne 6 godzin; po tym czasie odśwież stronę.
      </p>
      <div className="mt-6 flex flex-col gap-10">
        {items.map((item) => (
          <WatermarkPreviewPlayer key={item.videoId} title={item.title} note={item.note} cleanUrl={item.cleanUrl} watermarkedUrl={item.watermarkedUrl} />
        ))}
      </div>
    </main>
  );
}
