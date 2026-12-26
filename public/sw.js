// The "no internet" screen, nothing else. Only page navigations pass through here, always straight from the network; when
// the network is gone, the page below is shown instead of the browser's error. Nothing is ever stored: an older worker
// kept pages in a cache and phones showed a stale site (#1320), so do not add caching here.
const TEXTS = {
  "pl": [
    "Brak internetu",
    "Sprawdź połączenie. Strona wczyta się sama, gdy sieć wróci.",
    "Spróbuj ponownie"
  ],
  "en": [
    "No internet",
    "Check your connection. The page will load by itself once you are back online.",
    "Try again"
  ],
  "de": [
    "Kein Internet",
    "Prüfe deine Verbindung. Die Seite lädt von selbst, sobald du wieder online bist.",
    "Erneut versuchen"
  ],
  "es": [
    "Sin internet",
    "Revisa tu conexión. La página se cargará sola cuando vuelva la red.",
    "Reintentar"
  ],
  "fr": [
    "Pas d’internet",
    "Vérifie ta connexion. La page se chargera toute seule au retour du réseau.",
    "Réessayer"
  ],
  "it": [
    "Niente internet",
    "Controlla la connessione. La pagina si caricherà da sola quando torna la rete.",
    "Riprova"
  ],
  "pt": [
    "Sem internet",
    "Verifique sua conexão. A página carrega sozinha quando a rede voltar.",
    "Tentar de novo"
  ],
  "zh": [
    "没有网络",
    "请检查网络连接。恢复联网后，页面会自动加载。",
    "重试"
  ]
};
// The site's name as in the top bar (app/components/brand/PolutekWordmarkCom.tsx).
const LOGO = '<path style="fill:#01286a" d="M11.08 2.35H45.8a33.04 33.04 0 0 1 0 66.09H24.78v23.47a11.1 11.1 0 0 1-11.08 11.08h-2.62A11.1 11.1 0 0 1 0 91.91V13.43A11.1 11.1 0 0 1 11.08 2.35m13.7 21.89v22.3h18.6a11.15 11.15 0 0 0 0-22.3ZM86.7 51.91a51.91 51.91 0 0 1 103.83 0 51.91 51.91 0 0 1-103.83 0m23.91-.5a27.87 28.88 0 0 0 55.74 0 27.87 28.88 0 0 0-55.74 0m91.77-38.99a11.1 11.1 0 0 1 11.09-11.08h2.78a11.1 11.1 0 0 1 11.08 11.08v65.85h33.21a11.1 11.1 0 0 1 11.09 11.09v1.54a11.1 11.1 0 0 1-11.09 11.08h-47.07a11.1 11.1 0 0 1-11.09-11.08Zm78.04.07A11.1 11.1 0 0 1 291.5 1.41h3.16a11.1 11.1 0 0 1 11.08 11.08v49.3a18.3 18.3 0 0 0 36.6 0v-49.3a11.1 11.1 0 0 1 11.09-11.08h2.78a11.1 11.1 0 0 1 11.08 11.08v51.28A40.3 40.3 0 0 1 327 104.06h-6.28a40.3 40.3 0 0 1-40.3-40.29Zm97.69.57a11.1 11.1 0 0 1 11.08-11.08h63.09a11.1 11.1 0 0 1 11.08 11.08v.1a11.1 11.1 0 0 1-11.08 11.08h-18.97v67.67a11.1 11.1 0 0 1-11.08 11.08h-2.18a11.1 11.1 0 0 1-11.08-11.08V24.24h-19.78a11.1 11.1 0 0 1-11.08-11.08Zm95.4.04a11.1 11.1 0 0 1 11.08-11.09h53.74a11.06 11.06 0 0 1 11.07 11.07 11.06 11.06 0 0 1-11.07 11.06h-40.18v15.85h32.78a10.7 10.7 0 0 1 10.68 10.68 10.7 10.7 0 0 1-10.68 10.68h-32.78v17.9h40.16a11.1 11.1 0 0 1 11.09 11.08v.57a11.1 11.1 0 0 1-11.09 11.08h-53.72a11.1 11.1 0 0 1-11.08-11.08Zm88.31-.84A11.1 11.1 0 0 1 572.9 1.18h2.99a11.1 11.1 0 0 1 11.08 11.08v28.31l36.17-37.25a12.26 12.26 0 1 1 17.17 17.49l-30.22 28.25 31.41 32.97a12.81 12.81 0 1 1-18.76 17.45L591.85 65.5l-4.88 4.88v21.53a11.1 11.1 0 0 1-11.08 11.08h-2.99a11.1 11.1 0 0 1-11.08-11.08Z"></path><g style="fill:#2563eb"><circle cx="668.53" cy="89.71" r="12"></circle><path transform="translate(708.15 0)" fill-rule="evenodd" d="M86.7 51.91a51.91 51.91 0 0 1 103.83 0 51.91 51.91 0 0 1-103.83 0m23.91-.5a27.87 28.88 0 0 0 55.74 0 27.87 28.88 0 0 0-55.74 0"></path></g><g style="stroke:#2563eb" fill="none" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"><path d="M772.60 25.20A39.91 39.91 0 1 0 772.60 78.62"></path><path d="M921.18 89.71V14.35L964.18 66L1007.18 14.35V89.71"></path></g>';

function pickLanguage(pathname) {
  const candidates = [pathname.split("/")[1], ...(self.navigator.languages || [self.navigator.language])];
  for (const candidate of candidates) {
    const language = String(candidate || "").slice(0, 2).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(TEXTS, language) && (candidate.length === 2 || candidate[2] === "-")) return language;
  }
  return "en";
}

function offlinePage(pathname) {
  const language = pickLanguage(pathname);
  const [title, text, retry] = TEXTS[language];
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#f7f9fc"><title>${title}</title><style>
html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:24px;background:#f7f9fc;color:#111827;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center}
main{max-width:340px}svg{position:fixed;right:calc(24px + env(safe-area-inset-right));bottom:calc(24px + env(safe-area-inset-bottom));width:132px;overflow:visible}h1{margin:0 0 10px;font-size:26px;font-weight:700}p{margin:0 0 14px;color:#5d6679;font-size:16px;line-height:1.5}
a{display:inline-block;padding:12px 16px;border-radius:8px;color:#5d6679;font-size:15px;font-weight:500;text-decoration:underline;text-decoration-color:#c3cad6;text-decoration-thickness:1px;text-underline-offset:5px}a:hover{color:#111827}a:focus-visible{outline:2px solid #93b4f8}
</style></head><body><main><h1>${title}</h1><p>${text}</p><a href="" onclick="location.reload();return false">${retry}</a></main><svg viewBox="0 0 1019.18 104.06" role="img" aria-label="POLUTEK.COM">${LOGO}</svg><script>addEventListener("online",function(){location.reload()})</script></body></html>`;
}

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key);
      // The browser starts the request without waiting for this worker, so pages open as fast as without it.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) || (await fetch(event.request));
      } catch {
        return new Response(offlinePage(new URL(event.request.url).pathname), {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
    })(),
  );
});
