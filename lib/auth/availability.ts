import { NextResponse } from "next/server";
import { AppError } from "@/lib/modules/shared/app-error";

/**
 * DP06 / K09, the fail-closed half: when the session lookup fails, operations on money (payments,
 * Premium purchase, payment status), the admin role and role changes refuse with 503 and this message,
 * instead of acting on a guessed identity or answering a misleading "sign in again" (401).
 */
export const AUTH_UNAVAILABLE_CODE = "AUTH_UNAVAILABLE";
export const AUTH_UNAVAILABLE_MESSAGE =
  "Logowanie jest chwilowo niedostępne, dlatego płatności i zmiany na koncie są wstrzymane. Spróbuj ponownie za kilka minut.";

const NO_STORE = { "cache-control": "no-store", "retry-after": "60" };

export function authUnavailableError(): AppError {
  return new AppError(AUTH_UNAVAILABLE_MESSAGE, 503, AUTH_UNAVAILABLE_CODE);
}

export function authUnavailableResponse(): NextResponse {
  return NextResponse.json({ error: AUTH_UNAVAILABLE_CODE, message: AUTH_UNAVAILABLE_MESSAGE }, { status: 503, headers: NO_STORE });
}
