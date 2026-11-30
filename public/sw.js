/* MotorBoy PWA service worker
 *
 * หลักคิด: "เว็บคือแอป" — แก้โค้ดฝั่งเว็บแล้ว deploy ขึ้น Pages จบ ผู้ใช้ไม่ต้องอัปเดทอะไร
 *   - หน้าเว็บ (navigation): network-first เสมอ → ได้เวอร์ชันใหม่ทันทีที่ deploy
 *     ถ้าออฟไลน์จึงตกไปใช้ shell ที่แคชไว้ล่าสุด
 *   - /api/*: ไม่แคชเด็ดขาด (ข้อมูลสด rate limit และความเป็นส่วนตัวต้องเหมือนเดิม)
 *   - *.apk: ไม่แคชเด็ดขาด (ไฟล์ใหญ่ และต้องได้ตัวล่าสุดเสมอ — แคชค้าง = ช่างติดตั้งรุ่นเก่าแล้วงง)
 *   - asset ชื่อ hash (/assets/*) + ไอคอน: cache-first (ชื่อไฟล์เปลี่ยนทุก build จึงไม่เก่าค้าง)
 */
// v2: ย้ายฟอนต์มาโฮสต์เอง (ไทย+ละติน+โมโน) → บังคับล้างแคชเก่าที่เก็บ CSS แบบไม่มีฟอนต์ไทย
// v3: กันไฟล์ APK เข้าแคชของ service worker (หน้า /apk.html สำหรับโหลดแอป)
const CACHE = 'motorboy-pwa-v3';
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];
const IMMUTABLE_PREFIXES = ['/assets/', '/icons/'];
const IMMUTABLE_FILES = ['/logo.webp', '/manifest.webmanifest', '/favicon.ico'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // ฟอนต์/ทรัพยากรข้ามถิ่น: ให้เครือข่ายจัดการเอง
  if (url.pathname.startsWith('/api/')) return;    // API = สดเสมอ ไม่เข้าแคช
  if (url.pathname.endsWith('.apk')) return;       // APK = สดเสมอ และไม่กินพื้นที่แคชของ PWA

  // เปิดหน้าเว็บ: ต้องได้เวอร์ชันใหม่ล่าสุดก่อน ถ้าออฟไลน์ค่อยใช้ shell ที่แคชไว้
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  const immutable =
    IMMUTABLE_PREFIXES.some((p) => url.pathname.startsWith(p)) || IMMUTABLE_FILES.includes(url.pathname);

  if (immutable) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
            return res;
          })
      )
    );
    return;
  }

  // ไฟล์อื่นที่เหลือ: network-first แล้วเก็บสำเนาไว้ใช้ตอนออฟไลน์
  event.respondWith(
    fetch(request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
        return res;
      })
      .catch(() => caches.match(request))
  );
});
