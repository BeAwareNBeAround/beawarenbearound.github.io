// Intercept Range requests for precached same-origin audio BEFORE Workbox's
// PrecacheRoute handles them. Workbox's PrecacheRoute matches before
// runtimeCaching and does not attach RangeRequestsPlugin, so without this
// handler browsers receive 200 OK without Content-Range (breaking Safari/WebKit
// offline playback and Chromium/Firefox offline seeking).
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!/\/resources\/.+\.(?:mp3|m4a|ogg|wav)$/i.test(url.pathname)) return;

  event.respondWith((async () => {
    const cached = await caches.match(url.href, { ignoreSearch: true });
    if (!cached || !cached.ok) {
      return fetch(request);
    }

    const blob = await cached.blob();
    const total = blob.size;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (match[1] === '' && match[2] === '')) {
      return new Response('', {
        status: 416,
        statusText: 'Range Not Satisfiable',
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }

    let start;
    let end;
    if (match[1] === '') {
      // Suffix byte-range: bytes=-N (last N bytes)
      const suffixLength = Number(match[2]);
      if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
        return new Response('', {
          status: 416,
          statusText: 'Range Not Satisfiable',
          headers: { 'Content-Range': `bytes */${total}` },
        });
      }
      start = Math.max(total - suffixLength, 0);
      end = total - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) {
      return new Response('', {
        status: 416,
        statusText: 'Range Not Satisfiable',
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }

    const sliced = blob.slice(start, end + 1);
    const headers = new Headers(cached.headers);
    headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
    headers.set('Content-Length', String(sliced.size));
    headers.set('Accept-Ranges', 'bytes');

    return new Response(sliced, {
      status: 206,
      statusText: 'Partial Content',
      headers,
    });
  })());
});
