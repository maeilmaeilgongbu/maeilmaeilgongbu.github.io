/* 매일매일 Service Worker (v2.3.8)
 * - 앱 껍데기(index.html·manifest·아이콘)만 미리 저장해 두고,
 *   Supabase 같은 외부 API·POST 요청은 절대 캐시하지 않고 그대로 통과시킨다.
 *   (실시간 채팅·대국·로그인이 캐시에 가로막히면 안 됨)
 */
var VERSION = '2.3.8';
var CACHE = 'maeilmaeil-v' + VERSION;
var CORE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './apple-touch-icon-180.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    var cache = null;
    try { cache = await caches.open(CACHE); } catch (e) { cache = null; }
    if (cache) {
      await Promise.all(CORE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { return null; });
      }));
    }
    try { await self.skipWaiting(); } catch (e) {}
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try {
      var keys = await caches.keys();
      await Promise.all(keys.map(function (key) {
        if (key.indexOf('maeilmaeil-') === 0 && key !== CACHE) { return caches.delete(key); }
        return null;
      }));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});

function offlinePage() {
  return caches.match('./index.html', { cacheName: CACHE }).then(function (hit) {
    return hit || caches.match('./');
  });
}

function isStatic(url) {
  var p = url.pathname;
  return /\.(png|jpg|jpeg|gif|svg|webp|ico|css|js|json|woff2?|ttf)$/i.test(p);
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* 1) POST·PUT·DELETE 등 데이터 요청과 외부(Supabase) 요청은 캐시 없이 그대로 통과 */
  if (req.method !== 'GET' || url.origin !== self.location.origin) {
    event.respondWith(fetch(req));
    return;
  }

  /* 2.1) 앱 설치 파일(.apk)은 캐시하지 않고 네트워크로 직통 */
  if (/\.apk$/i.test(url.pathname)) {
    event.respondWith(fetch(req));
    return;
  }

  /* 2) 범위 요청(range)은 통과 */
  if (req.headers && req.headers.get && req.headers.get('range')) {
    event.respondWith(fetch(req));
    return;
  }

  var isNav = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0;

  /* 3) 화면(HTML)은 네트워크 우선 — 새 버전이 바로 보이고, 오프라인이면 저장해 둔 화면 */
  if (isNav) {
    event.respondWith((async function () {
      try {
        var fresh = await fetch(req);
        if (fresh && fresh.ok) {
          try {
            var copy = fresh.clone();
            var c = await caches.open(CACHE);
            await c.put(req, copy);
          } catch (e) {}
        }
        return fresh;
      } catch (e) {
        var cached = await caches.match(req, { cacheName: CACHE });
        if (cached) { return cached; }
        var page = await offlinePage();
        if (page) { return page; }
        return new Response('오프라인 상태예요. 인터넷에 연결되면 다시 열어 주세요.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  /* 4) 정적 파일은 저장본 우선 + 뒤에서 조용히 새로 받기 */
  if (isStatic(url)) {
    event.respondWith((async function () {
      var cached = await caches.match(req, { cacheName: CACHE });
      var fetching = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { return c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return null; });
      if (cached) { return cached; }
      var res = await fetching;
      if (res) { return res; }
      return new Response('', { status: 504 });
    })());
  }
});
