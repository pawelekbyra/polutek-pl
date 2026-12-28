/**
 * One flag for "the Studio has work that would be lost" (an edited video form, a running upload). The editor and
 * the upload wizard set it; the Studio navigation and the in-page "back" buttons read it before they leave.
 * `beforeunload` covers reload and closing the tab while the flag is set.
 */

let dirty = false;
let listening = false;

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!dirty) return;
  event.preventDefault();
  // Legacy browsers need a returnValue to show their own prompt.
  event.returnValue = "";
}

/**
 * Links outside the Studio (logo, avatar menu, notifications) move away without asking the editor. Caught in the
 * capture phase, before the router sees the click. The Studio itself navigates with buttons (confirmLeave).
 */
function onLinkClick(event: MouseEvent) {
  if (!dirty || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
  const url = new URL(link.href, window.location.href);
  if (url.hash && url.pathname === window.location.pathname) return;
  if (confirmLeave(leaveMessage())) {
    setUnsavedWork(false);
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/** The question for moves that start outside the Studio's own texts. */
export function leaveMessage(): string {
  return typeof document !== "undefined" && document.documentElement.lang.startsWith("pl")
    ? "Masz niezapisane zmiany. Wyjść bez zapisywania?"
    : "You have unsaved changes. Leave without saving?";
}

export function setUnsavedWork(value: boolean): void {
  dirty = value;
  if (typeof window === "undefined") return;
  if (value && !listening) {
    window.addEventListener("beforeunload", onBeforeUnload);
    if (typeof document !== "undefined") document.addEventListener("click", onLinkClick, true);
    listening = true;
  } else if (!value && listening) {
    window.removeEventListener("beforeunload", onBeforeUnload);
    if (typeof document !== "undefined") document.removeEventListener("click", onLinkClick, true);
    listening = false;
  }
}

export function hasUnsavedWork(): boolean {
  return dirty;
}

/** True when it is fine to leave: nothing unsaved, or the user confirmed. */
export function confirmLeave(message: string): boolean {
  if (!dirty) return true;
  if (typeof window === "undefined") return true;
  return window.confirm(message);
}
