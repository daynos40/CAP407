const CACHE_NAME = 'cap407-offline-v2';
const APP_SHELL = [
  './',
  './manifest.webmanifest',
  './apple-touch-icon.png'
];

async function cleanResponse(res) {
  if (!res || !res.redirected) return res;
  const body = await res.arrayBuffer();
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: new Headers(res.headers)
  });
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(
        APP_SHELL.map(url =>
          fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }))
            .then(async res => {
              if (res && res.ok) {
                const safeRes = await cleanResponse(res);
                return cache.put(url, safeRes);
              }
            })
            .catch(() => {})
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key.startsWith('cap407-offline-') && key !== CACHE_NAME)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(request, ms = 4000) {
  if (typeof AbortController === 'undefined') {
    return fetch(request);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(request, { signal: controller.signal })
    .then(res => {
      clearTimeout(timer);
      return res;
    })
    .catch(err => {
      clearTimeout(timer);
      throw err;
    });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin requests (e.g. Google Apps Script sync)
  if (url.origin !== self.location.origin) return;

  const isHtmlNav =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html');

  if (isHtmlNav) {
    event.respondWith(
      fetchWithTimeout(new Request('./', { cache: 'no-cache', credentials: 'same-origin' }), 4000)
        .then(async res => {
          if (res && res.ok) {
            const safeRes = await cleanResponse(res);
            const copy = safeRes.clone();
            caches.open(CACHE_NAME).then(cache => cache.put('./', copy).catch(() => {}));
            return safeRes;
          }
          return res;
        })
        .catch(() =>
          caches.match('./')
            .then(hit => hit || caches.match(req, { ignoreSearch: true }))
        )
    );
    return;
  }

  // Static same-origin assets (icons, manifest): stale-while-revalidate
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      const networkFetch = fetch(req)
        .then(async res => {
          if (res && res.ok) {
            const safeRes = await cleanResponse(res);
            const copy = safeRes.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy).catch(() => {}));
            return safeRes;
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
