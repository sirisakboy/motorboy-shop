/* สคริปต์ของหน้า /apk.html — ตรวจให้ก่อนว่ารอบ deploy ล่าสุดแนบ APK มาจริงไหม แล้วค่อยโชว์ปุ่มโหลด
 *
 * ทำไมต้องมีขั้นตรวจ (ไม่โยนลิงก์ .apk ให้ช่างกดเอาเอง):
 *   1) repo นี้เป็น private → ลิงก์ artifact/Release ของ GitHub ต้องล็อกอินก่อนกดโหลดเสมอ ไม่สะดวกหน้างาน
 *      จึงให้ CI แนบ APK มากับเว็บร้าน (ดู .github/workflows/deploy-pages.yml ขั้น "แนบ APK ล่าสุดไปกับเว็บ")
 *   2) APK ไม่ได้คอมมิตเข้า repo → ถ้ารอบ deploy ล่าสุดมาจากทางที่ไม่ได้แนบไฟล์มา (เช่น Git integration
 *      ในแดชบอร์ด Cloudflare) จะไม่เจอ /motorboy.apk และกฎใน _redirects จะส่ง /index.html กลับมาแทน
 *      = ช่างได้ไฟล์ HTML ชื่อ .apk ไปติดตั้ง แล้วพังแบบไม่รู้สาเหตุ
 *   3) ไฟล์นี้จึงต้องเป็นไฟล์นอก (ไม่ใช่ inline script) เพราะ CSP ของร้านตั้ง script-src 'self'
 */
(function () {
  var APK_URL = '/motorboy.apk';
  var statusEl = document.getElementById('status');
  var dlEl = document.getElementById('dl');
  var retryEl = document.getElementById('retry');
  var hintEl = document.getElementById('hint');
  if (!statusEl || !dlEl || !hintEl) return;

  function fmtBytes(n) {
    var v = Number(n);
    if (!v || v < 1) return '';
    if (v > 1048576) return (v / 1048576).toFixed(1) + ' MB';
    return Math.round(v / 1024) + ' KB';
  }

  function showReady(size, lastModified, type) {
    statusEl.innerHTML = '<span class="ok">✅ พร้อมโหลด</span> — รอบ deploy ล่าสุดแนบ APK มาแล้ว';
    var bits = [];
    if (size) bits.push('ขนาด ' + size);
    if (lastModified) bits.push('ไฟล์เมื่อ ' + lastModified);
    if (type) bits.push('ชนิดไฟล์ ' + type);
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

  fetch(APK_URL, { method: 'HEAD', cache: 'no-store' })
    .then(function (res) {
      var type = res.headers.get('content-type') || '';
      var looksLikeApk = type.indexOf('android.package-archive') !== -1 || type.indexOf('octet-stream') !== -1;
      if (!res.ok) {
        showMissing('เซิร์ฟเวอร์ตอบ ' + res.status + ' — ดูทางออกที่การ์ดข้างล่าง');
        return;
      }
      if (type.indexOf('text/html') !== -1 || !looksLikeApk) {
        showMissing(
          'ลิงก์ ' + APK_URL + ' ส่งหน้าเว็บกลับมาแทนไฟล์ APK (ชนิดไฟล์: ' + (type || 'ไม่บอก') +
          ') = รอบ deploy นี้ไม่ได้แนบ APK มาด้วย'
        );
        return;
      }
      var lm = res.headers.get('last-modified');
      showReady(
        fmtBytes(res.headers.get('content-length')),
        lm ? new Date(lm).toLocaleString('th-TH') : '',
        type.split(';')[0]
      );
    })
    .catch(function () {
      showMissing('ตรวจไม่ได้ (เน็ตหลุดหรือออฟไลน์) — ลองใหม่เมื่ออยู่ในเน็ตร้าน');
    });
})();
