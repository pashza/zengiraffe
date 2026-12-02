const ML_CACHE = 'zen-giraffe-ml-v1';
const LEGACY_CACHES = ['pose-giraffe-wasm', 'pose-giraffe-models'];

function withWasmMime(res, pathname) {
  if (!pathname.endsWith('.wasm')) return res;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/wasm')) return res;
  const headers = new Headers(res.headers);
  headers.set('content-type', 'application/wasm');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function handleMlAsset(request, event) {
  const url = new URL(request.url);
  const isWasm = url.pathname.endsWith('.wasm');

  try {
    const cache = await caches.open(ML_CACHE);
    const cached = await cache.match(request);
    if (cached && cached.ok) {
      return withWasmMime(cached, url.pathname);
    }
  } catch {
    /* CacheStorage unavailable (e.g. private browsing) — continue to network */
  }

  const networkRes = await fetch(request);
  if (!networkRes || !networkRes.ok) {
    return networkRes;
  }

  try {
    // Buffer instead of response.clone() to avoid Firefox stream-tee AbortError
    // during WebAssembly.instantiateStreaming().
    const buf = await networkRes.arrayBuffer();
    const headers = new Headers(networkRes.headers);
    if (isWasm) {
      headers.set('content-type', 'application/wasm');
    }
    const toCache = new Response(buf.slice(0), {
      status: networkRes.status,
      statusText: networkRes.statusText,
      headers,
    });
    event.waitUntil(
      caches
        .open(ML_CACHE)
        .then((cache) => cache.put(request, toCache))
        .catch(() => {}),
    );
    return new Response(buf, {
      status: networkRes.status,
      statusText: networkRes.statusText,
      headers,
    });
  } catch {
    return fetch(request);
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all(
      LEGACY_CACHES.map((name) => caches.delete(name).catch(() => false)),
    ).catch(() => {}),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/mediapipe/wasm/') ||
    url.pathname.startsWith('/models/')
  ) {
    event.respondWith(handleMlAsset(request, event));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        if ('focus' in client) {
          await client.focus();
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow('./');
      }
    })()
  );
});
