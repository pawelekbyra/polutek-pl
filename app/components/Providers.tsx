"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { LanguageProvider } from "./LanguageContext";
import { ToastProvider } from "@/app/hooks/useToast";
import { MotionConfig } from "framer-motion";
import { usePathname } from "next/navigation";
import { getRouteLocaleFromPathname, type Locale } from "@/lib/i18n/routing";
import type { Catalog } from "@/lib/i18n/ui";
import { PremiumPassSync } from "./premium-pass/PremiumPassSync"; // patron zone: refresh after a Premium purchase

const CLIENT_API_GET_TIMEOUT_MS = 15_000;
const TIMEOUT_PATHS = [
  "/api/media-source",
  "/api/comments",
  "/api/channel/sidebar",
];

function shouldTimeoutClientApiGet(input: RequestInfo | URL, init?: RequestInit) {
  const method = (
    init?.method ||
    (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")
  ).toUpperCase();

  if (method !== "GET") return false;

  try {
    const inputUrl =
      typeof input === "string" || input instanceof URL
        ? input.toString()
        : input.url;
    const url = new URL(inputUrl, window.location.origin);

    if (url.origin !== window.location.origin) return false;
    return TIMEOUT_PATHS.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`));
  } catch {
    return false;
  }
}

function withTimeoutSignal(init: RequestInit | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const upstreamSignal = init?.signal;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const abortFromUpstream = () => controller.abort(upstreamSignal?.reason);
  if (upstreamSignal?.aborted) abortFromUpstream();
  else upstreamSignal?.addEventListener("abort", abortFromUpstream, { once: true });

  timeoutId = setTimeout(() => controller.abort(new DOMException("Client API request timed out", "TimeoutError")), timeoutMs);

  return {
    init: { ...init, signal: controller.signal },
    cleanup: () => {
      if (timeoutId) clearTimeout(timeoutId);
      upstreamSignal?.removeEventListener("abort", abortFromUpstream);
    },
  };
}

function installClientApiFetchTimeout() {
  const w = window as typeof window & {
    __polutekClientApiFetchTimeoutInstalled?: boolean;
  };

  if (w.__polutekClientApiFetchTimeoutInstalled) return;
  w.__polutekClientApiFetchTimeoutInstalled = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!shouldTimeoutClientApiGet(input, init)) {
      return originalFetch(input, init);
    }

    const { init: timedInit, cleanup } = withTimeoutSignal(init, CLIENT_API_GET_TIMEOUT_MS);
    try {
      return await originalFetch(input, timedInit);
    } finally {
      cleanup();
    }
  }) as typeof window.fetch;
}

const BARE_POLISH_DOCUMENTS = new Set(["/regulamin", "/polityka-prywatnosci", "/regulamin-premium"]);

export default function Providers({
  children,
  initialLanguage,
  initialCatalog,
}: {
  children: React.ReactNode;
  initialLanguage?: Locale;
  /** Interface catalog of `initialLanguage` (null for Polish/English), loaded by the root layout. */
  initialCatalog?: Catalog | null;
}) {
  if (typeof window !== "undefined") {
    installClientApiFetchTimeout();
  }

  const pathname = usePathname();
  // The bare legal addresses are the Polish documents (middleware serves them from /pl). Without this the static page's
  // fallback language ("en") switched a Polish guest's interface to English and saved that choice.
  const routeLocale = useMemo(
    () => getRouteLocaleFromPathname(pathname || "/") ?? (BARE_POLISH_DOCUMENTS.has(pathname || "") ? ("pl" as const) : null),
    [pathname],
  );
  const effectiveInitialLanguage = routeLocale ?? initialLanguage;

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 60 * 2, // komentarze świeże 2 minuty
            gcTime: 1000 * 60 * 10,
            refetchOnWindowFocus: false, // YouTube też tak robi
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PremiumPassSync />
      <LanguageProvider
        initialLanguage={effectiveInitialLanguage}
        forcedLanguage={routeLocale ?? undefined}
        initialCatalog={initialCatalog}
        initialCatalogLanguage={initialLanguage}
      >
        <MotionConfig reducedMotion="user">
          <ToastProvider>{children}</ToastProvider>
        </MotionConfig>
      </LanguageProvider>
    </QueryClientProvider>
  );
}
