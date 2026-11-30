/* สคริปต์ของหน้า /apk.html — ตรวจให้ก่อนว่ารอบ deploy ล่าสุดแนบ APK มาจริงไหม แล้วค่อยโชว์ปุ่มโหลด
 *
 * ทำไมต้องมีขั้นตรวจ (ไม่โยนลิงก์ .apk ให้ช่างกดเอาเอง):
 *   1) repo นี้เป็น private → ลิงก์ artifact/Release ของ GitHub ต้องล็อกอินก่อนกดโหลดเสมอ ไม่สะดวกหน้างาน
 *      จึงให้ CI แนบ APK มากับเว็บร้าน (ดู .github/workflows/deploy-pages.yml ขั้น "แนบ APK ล่าสุดไปกับเว็บ")
 *   2) APK ไม่ได้คอมมิตเข้า repo → ถ้ารอบ deploy ล่าสุดมาจากทางที่ไม่ได้แนบไฟล์มา (เช่น Git integration
 *      ในแดชบอร์ด Cloudflare) จะไม่เจอ /motorboy.apk และกฎใน _redirects จะส่ง /index.html กลับมาแทน
 *      = ช่างได้ไฟล์ HTML ชื่อ .apk ไปติดตั้ง แล้วพังแบบไม่รู้สาเหตุ
 *   3) ไฟล์นี้จึงต้องเป็นไฟล์นอก (ไม่ใช่ inline script) เพราะ CSP ของร้านตั้ง script-src 'self'
 *
 * วิธีตัดสินว่า "ไฟล์ที่มีเป็น APK จริง" — ไม่เชื่อ content-type ตัวเดียว เพราะบางเซิร์ฟเวอร์ส่งค่าว่างมาให้
 * (เจอจริง: Vite ตอน dev ตอบ Content-Type ว่างเปล่าสำหรับนามสกุล .apk → ถ้าเชื่อแบบตรงตัวจะฟ้องว่า
 *  "ยังไม่มีไฟล์" ทั้งที่ไฟล์อยู่ครบและโหลดได้ = เตือนมั่วและขวางทางช่าง) จึงไล่ตรวจ 3 ชั้น:
 *   ชั้น 1  content-type เป็น text/html  → ไม่ใช่แน่นอน (โดน SPA fallback) → แจ้งยังไม่มี
 *   ชั้น 2  ขนาดไฟล์ (content-length) ≥ 200 KB และไม่ใช่ HTML → APK จริง (หน้าเว็บ/JSON error เล็กกว่านี้มาก)
 *   ชั้น 3  ถ้ายังไม่ชัด → GET 4 ไบต์แรก (Range) แล้วดู magic ของ ZIP คือ "PK\x03\x04"
 *           (APK = ไฟล์ ZIP ชนิดหนึ่ง) → เจอ PK = ใช้ได้ ไม่เจอ = ไม่ใช่ไฟล์ติดตั้ง
 */
(function () {
  var APK_URL = '/motorboy.apk';
  var MIN_APK_BYTES = 200 * 1024; // APK ของร้านจริง ๆ ~1.6 MB — เกณฑ์นี้กันหน้าเว็บ/JSON ปลอมเป็น APK
  var statusEl = document.getElementById('status');
  var dlEl = document.getElementById('dl');
  var retryEl = document.getElementById('retry');
  var hintEl = document.getElementById('hint');
  if (!statusEl || !dlEl || !hintEl) return;

  function fmtBytes(n) {
    var v = Number(n);
    if (!v || v < 1) return '';
    if (v > 1048576) return (v / 1048576).toFixed(2) + ' MB';
    return Math.round(v / 1024) + ' KB';
  }

  function showReady(size, lastModified, how) {
    statusEl.innerHTML = '<span class="ok">✅ พร้อมโหลด</span> — รอบ deploy ล่าสุดแนบ APK มาแล้ว';
    var bits = [];
    if (size) bits.push('ขนาด ' + size);
    if (lastModified) bits.push('ไฟล์เมื่อ ' + lastModified);
    if (how) bits.push('ตรวจเจอจาก ' + how);
    hintEl.textContent = bits.length ? bits.join(' · ') : '';
    dlEl.style.display = 'flex';
    if (retryEl) retryEl.style.display = 'none';
  }

  function showMissing(reason) {
    statusEl.innerHTML = '<span class="warn">⚠️ ยังไม่มีไฟล์ APK ในรอบ deploy นี้</span>';
    hintEl.textContent = reason;
    dlEl.style.display = 'none';
    if (retryEl) retryEl.style.display = 'flex';
  }

  function meta(res) {
    var type = (res.headers.get('content-type') || '').toLowerCase();
    var len = Number(res.headers.get('content-length') || 0);
    var lm = res.headers.get('last-modified');
    return {
      type: type,
      size: fmtBytes(len),
      bytes: len,
      when: lm ? new Date(lm).toLocaleString('th-TH') : '',
      isHtml: type.indexOf('text/html') !== -1
    };
  }

  // ชั้น 3: อ่าน 4 ไบต์แรกดู magic ของ ZIP ("PK") — ขอแบบ Range เพื่อไม่ต้องโหลดทั้งไฟล์
  function checkZipMagic(m) {
    return fetch(APK_URL, { method: 'GET', headers: { Range: 'bytes=0-3' }, cache: 'no-store' })
      .then(function (res) { return res.arrayBuffer(); })
      .then(function (buf) {
        var b = new Uint8Array(buf);
        if (b.length >= 2 && b[0] === 0x50 && b[1] === 0x4b) {
          showReady(m.size || 'ไม่บอกขนาด', m.when, 'magic ของไฟล์ ZIP (PK)');
          return;
        }
        showMissing('ไฟล์ที่อยู่ไม่ใช่ APK (เปิดหัวไฟล์ดูแล้วไม่ใช่ ZIP) — ดูทางออกที่การ์ดข้างล่าง');
      })
      .catch(function () {
        showMissing('ตรวจหัวไฟล์ไม่ได้ (เน็ตหลุดหรือออฟไลน์) — ลองใหม่เมื่ออยู่ในเน็ตร้าน');
      });
  }

  fetch(APK_URL, { method: 'HEAD', cache: 'no-store' })
    .then(function (res) {
      var m = meta(res);
      if (!res.ok) {
        showMissing('เซิร์ฟเวอร์ตอบ ' + res.status + ' — ดูทางออกที่การ์ดข้างล่าง');
        return;
      }
      if (m.isHtml) {
        showMissing(
          'ลิงก์ ' + APK_URL + ' ส่งหน้าเว็บกลับมาแทนไฟล์ APK = รอบ deploy นี้ไม่ได้แนบ APK มาด้วย'
        );
        return;
      }
      if (m.bytes >= MIN_APK_BYTES) {
        showReady(m.size, m.when, 'ขนาดไฟล์ ' + (m.type ? 'ชนิด ' + m.type.split(';')[0] : '(เซิร์ฟเวอร์ไม่บอกชนิดไฟล์)'));
        return;
      }
      if (m.type.indexOf('android.package-archive') !== -1 || m.type.indexOf('octet-stream') !== -1) {
        showReady(m.size, m.when, 'ชนิดไฟล์ ' + m.type.split(';')[0]);
        return;
      }
      // ยังไม่ชัด (เซิร์ฟเวอร์ไม่บอกขนาดและไม่บอกชนิด) → เปิดหัวไฟล์ดูจริง ๆ
      checkZipMagic(m);
    })
    .catch(function () {
      showMissing('ตรวจไม่ได้ (เน็ตหลุดหรือออฟไลน์) — ลองใหม่เมื่ออยู่ในเน็ตร้าน');
    });
})();
