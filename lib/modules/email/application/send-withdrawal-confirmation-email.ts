// Durable confirmation that a withdrawal from a Premium purchase was received (Terms of Service § 11 ust. 2).
import { logger } from "@/lib/logger";
import { sendEmail } from "../infrastructure/resend-email.transport";

export async function sendWithdrawalConfirmationEmail(input: {
  to: string;
  language: "pl" | "en";
  paymentId: string;
  receivedAt: Date;
  /** Already formatted, e.g. "11,99 zł"; null when nothing is to be returned. */
  refund: string | null;
}): Promise<void> {
  const pl = input.language === "pl";
  const when = new Intl.DateTimeFormat(pl ? "pl-PL" : "en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw" }).format(input.receivedAt);
  const money = input.refund
    ? pl ? `Zwrot ${input.refund} trafi tą samą metodą płatności w ciągu 14 dni.` : `A refund of ${input.refund} goes back to the same payment method within 14 days.`
    : pl ? "Nie ma kwoty do zwrotu." : "There is no amount to refund.";
  const res = await sendEmail({
    to: input.to,
    subject: pl ? "Potwierdzenie odstąpienia od umowy" : "Confirmation of your withdrawal",
    html:
      `<p><strong>${pl ? "Przyjęliśmy Twoje oświadczenie o odstąpieniu od umowy Premium." : "We received your withdrawal from the Premium contract."}</strong></p>` +
      `<p>${pl ? "Data otrzymania" : "Received"}: ${when}<br>${pl ? "Płatność" : "Payment"}: ${input.paymentId}</p>` +
      `<p>${money} ${pl ? "Dostęp z tej płatności został wyłączony." : "The access bought with this payment is switched off."}</p>`,
    language: input.language,
    kind: "withdrawal-confirmation",
    idempotencyKey: `withdrawal-confirmation-${input.paymentId}`,
  });
  if (!res.ok) logger.error("[email] withdrawal confirmation mail failed", { name: res.error.name, statusCode: res.error.statusCode });
}
