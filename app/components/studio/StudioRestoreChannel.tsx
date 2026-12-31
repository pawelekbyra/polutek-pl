"use client";

import { useState } from "react";
import { useLanguage } from "@/app/components/LanguageContext";
import { jsonBody, studioApi, type StudioMe } from "./studio-client";
import { studioErrorText } from "./studio-errors";
import { Card, Notice, buttonClass } from "./ui";

/** The way back from "Delete channel": shown while the owner's deleted channel can still be restored. */
export default function StudioRestoreChannel({ channel, onRestored }: { channel: NonNullable<StudioMe["restorableChannel"]>; onRestored: () => void }) {
  const { tx, language } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      await studioApi("/api/studio/channel/restore", { method: "POST", ...jsonBody({ channelId: channel.id }) });
      onRestored();
    } catch (e) {
      setError(studioErrorText(e, tx, tx("Nie udało się przywrócić kanału.", "Could not restore the channel.")));
      setBusy(false);
    }
  };

  return (
    <Card title={tx("Usunięty kanał", "Deleted channel")}>
      <div className="grid max-w-xl gap-3">
        <p className="text-[14px] text-[var(--chan-ink)]">
          {tx(
            "Kanał „{0}” został usunięty. Możesz go przywrócić do {1}.",
            "The channel “{0}” was deleted. You can restore it until {1}.",
            channel.name,
            new Date(channel.deleteAfter).toLocaleDateString(language),
          )}
        </p>
        {error && <Notice kind="error">{error}</Notice>}
        <div>
          <button type="button" className={buttonClass} disabled={busy} onClick={restore}>
            {tx("Przywróć kanał", "Restore channel")}
          </button>
        </div>
      </div>
    </Card>
  );
}
