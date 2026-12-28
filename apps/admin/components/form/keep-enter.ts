import type { KeyboardEvent } from "react";

/** For forms whose buttons carry a decision: Enter in a one-line field must not send the form with the default one. */
export function keepEnterInField(event: KeyboardEvent<HTMLFormElement>): void {
  if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
}
