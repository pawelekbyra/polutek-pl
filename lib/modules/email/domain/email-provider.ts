/** What the email transport reports back (provider-neutral). */
export type EmailSendError = { name?: string; message: string; statusCode?: number | null };
export type EmailSendResult = { ok: true; id: string | null } | { ok: false; error: EmailSendError };

/** The provider may or may not have accepted the message (no answer after it could have been handed over): never resent automatically in bulk. */
export const SEND_OUTCOME_UNKNOWN = "send_outcome_unknown";
