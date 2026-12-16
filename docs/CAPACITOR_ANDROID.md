# MotorBoy Shine — Capacitor Android APK

เอกสารนี้อธิบาย APK ทางเลือกชุดใหม่ที่ใช้ Capacitor โดยเฉพาะ ไม่ได้แทน APK WebView เดิม
และทั้งสองตัวติดตั้งอยู่ในเครื่องเดียวกันได้

## อัตลักษณ์และขอบเขต

| | APK เดิม: MotorBoy | APK ใหม่: MotorBoy Shine |
|---|---|---|
| โครงสร้าง | Custom Android WebView shell | Capacitor 8 Android project |
| Application ID | `com.aistudio.motorboy.rxmtkp` | `com.motorboy.rcmb.shine` |
| เว็บไซต์ | โหลดเว็บที่ deploy อยู่ | bundle หน้าเว็บไว้ใน APK และโหลด API ผ่าน HTTPS |
| ไอคอน | ไอคอน MotorBoy เดิม | โลโก้ Shine ที่เจ้าของร้านส่งมา (`assets/logo.png`) |
| Build artifact | `motorboy-shell-debug-apk` | `motorboy-shine-capacitor-debug-apk` |

ไม่แก้ workflow/ตัวตนของ APK เดิมเพื่อทดสอบรุ่นใหม่ สามารถเปิดใช้เทียบกันหรือถอนตัวใดตัวหนึ่งได้
ข้อมูล LocalStorage/IndexedDB อยู่คนละ app origin และ **ไม่ย้ายข้าม APK อัตโนมัติ**; ใช้ Cloud Sync เดิมได้เมื่อตั้ง PIN ร้านแล้ว

## เวอร์ชันและ dependencies

โปรเจกต์ล็อก Capacitor `8.6.3` (`core`, `android`) กับปลั๊กอิน Android major 8 รุ่นล่าสุดที่ใช้ร่วมกับ Node 22 ได้
(รวม App, Browser, Camera, Clipboard, Device, Filesystem, Haptics, Keyboard, Share, Splash Screen, Status Bar และ Bluetooth LE สำหรับ OBD-II)
ไอคอน launcher, adaptive icon และ splash ที่สร้างจากโลโก้ Shine ถูกเก็บเป็น native resources ใน `android/`; ไม่เปลี่ยนไอคอน PWA/เว็บ

ตั้งใจไม่ติดตั้ง Capacitor CLI และ `@capacitor/assets` เพราะทุกครั้งที่ CI build ใช้เฉพาะ Android project/config, plugin registry, Gradle scaffolding และ brand assets ที่ตรวจทานและเก็บใน Git อยู่แล้ว
`npm run android:capacitor:sync` สร้างเว็บสำหรับแอปแล้วคัดลอกเฉพาะ `dist/` ไปยัง Android assets; ไม่แก้ plugin wiring หรือสร้างภาพใหม่โดยเงียบ ๆ
ถ้าเพิ่ม/เอา native plugin ออก ให้แก้ Gradle/plugin registry และ native permissions/resources ใน `android/` อย่างชัดเจน แล้วตรวจด้วย `npm run android:capacitor:check`
ถ้าเปลี่ยนโลโก้หรือ brand assets ให้อัปเดตไฟล์ Android resources ที่เก็บใน Git พร้อมกัน

เลือก Capacitor 8 เพราะ repo ล็อก Node 22 ใน `.nvmrc`; ไม่ควรอัปเกรด core/android/plugins ให้เป็นคนละ major แยกกัน

## Build ด้วยเครื่องพัฒนา

ต้องมี Node 22, JDK 21 และ Android SDK Platform 36 + Build Tools 36.0.0

```bash
npm ci
npm run android:capacitor:build
```

ถ้าต้องการตรวจแยกขั้น ให้รัน `npm run android:capacitor:sync` ก่อน แล้วค่อย `npm run android:capacitor:check`
(เช็กนี้ต้องมี web bundle ที่ sync เข้า Android project แล้ว)

ผลลัพธ์อยู่ที่ `android/app/build/outputs/apk/debug/app-debug.apk`
คำสั่ง build จะ bundle เว็บสำหรับ APK, ชี้ API ไปที่ `https://motorboy-shop.pages.dev`, คัดลอกเว็บเข้า Android assets โดยคง plugin wiring และ brand resources ที่เก็บใน Git,
ตรวจ manifest/origin และ assemble APK

## CI/CD อัตโนมัติ

`.github/workflows/build-capacitor-apk.yml` เป็น manual-only (ไม่มี trigger อัตโนมัติบน push/PR)
สั่ง build จาก Actions → **Build Android APK (Capacitor Shine)** → Run workflow
เมื่อผ่านแล้ว ดาวน์โหลด artifact `motorboy-shine-capacitor-debug-apk` จากหน้า run ได้ (เก็บ 7 วัน); auto-deploy เว็บจาก `main` ยังทำงานแยกตามปกติ

CI สร้าง **debug APK สำหรับ sideload** ไม่ได้ publish เข้า Play Store และยังไม่มี release signing key
เลข `versionCode` เพิ่มตาม GitHub Actions run number; debug keystore ของ runner อาจต่างกันในแต่ละ run
ถ้า Android แจ้ง signature conflict ตอนลงทับ debug APK รุ่นก่อน ให้ถอนรุ่นเดิมแล้วติดตั้งใหม่

## API และ secure origin

หน้าเว็บอยู่ใน APK ที่ `https://localhost` ซึ่งเป็น secure context สำหรับ WebView `getUserMedia` และ native bridge
Vite build สำหรับเว็บปกติยังใช้ API same-origin เหมือนเดิม; เฉพาะ `npm run build:capacitor` เท่านั้นที่เปลี่ยน `/api/*`
ให้เรียก production Pages API ผ่าน HTTPS

`functions/_middleware.ts` อนุญาต CORS เฉพาะ origin `https://localhost`, สำหรับ `/api/*` เท่านั้น และไม่เปิด credentials หรือ wildcard
เพื่อรองรับ preflight จาก Capacitor เท่านั้น เว็บ/PWA ปกติไม่เปลี่ยนพฤติกรรม

## สิทธิ์และ native integration

- **ไมโครโฟน:** `RECORD_AUDIO` และ `MODIFY_AUDIO_SETTINGS` อยู่ใน Android manifest; Capacitor `BridgeWebChromeClient`
  ขอ Android runtime permission ตอนหน้าเว็บเริ่ม `getUserMedia` เท่านั้น ไม่ถามตอนเปิดแอป
  Notebook และ Android live speech input ใช้ MediaRecorder ส่งคลิปไป Workers AI Whisper ผ่าน `/api/voice-note/transcribe` บน Cloudflare; Express ไม่มีบริการถอดเสียงและให้พิมพ์แทน Android ใช้ route นี้ ไม่ใช้ native SpeechRecognizer; browser/PWA hands-free speech API ยังขึ้นกับอุปกรณ์
- **กล้อง:** `CAMERA` ขอเมื่อใช้ WebView file chooser/capture; เลือกไฟล์ที่มีอยู่ใช้ system picker โดยไม่ขอสิทธิ์คลังรูปทั้งหมด
- **ไฟล์ส่งออก:** Capacitor Filesystem เขียน `Documents/MotorBoy/`; Android รุ่นเก่าเท่าที่จำเป็นใช้ storage permission ที่จำกัดถึง API 29
  Android รุ่นใหม่ใช้ scoped storage; แชร์บิลผ่าน native share sheet โดยเปิด FileProvider เฉพาะโฟลเดอร์แคช `motorboy-share/` ที่ใช้พักไฟล์แชร์ชั่วคราว
- **คัดลอกข้อความ / สั่น / ลิงก์นอก:** ใช้ Capacitor Clipboard, Haptics และ Browser ตามลำดับ
- **OBD-II BLE:** `@capacitor-community/bluetooth-le` ขอ `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT` ตอนผู้ใช้แตะเชื่อมต่อเท่านั้น; ใช้ `neverForLocation` และตัด location permissions ที่มากับ dependency ออกจาก manifest. ไม่ขอตำแหน่ง; การสแกนใน APK จำกัด Android 12+ (API 31+) เพื่อไม่ขอ location บน Android รุ่นเก่า
- ปิด backup ข้อมูลแอปและปิด cleartext traffic; ไม่มี location, contacts, SMS หรือ all-files permission

การแตะอนุญาตใน WebView ยังต้องผ่าน permission dialog ของ Android ด้วย หากเคยปฏิเสธ ให้เปิด Settings → Apps → **MotorBoy Shine** → Permissions
และตรวจสวิตช์ Microphone access ใน Quick Settings ของ Android 12+

## ทดสอบบนเครื่อง Android

CI ยืนยัน TypeScript, API routing/CORS, manifest, Capacitor assets และประกอบ APK ได้ แต่ sandbox นี้ไม่มี Android SDK/JDK สำหรับ build ในเครื่อง
และไม่มีมือถือ/Emulator สำหรับยืนยันสิทธิ์จริง ก่อนใช้งานจริงให้ติดตั้ง artifact บน Android แล้วลอง:

1. เปิด APK Shine (ตรวจชื่อ/โลโก้ให้ต่างจาก MotorBoy เดิม)
2. แตะฟีเจอร์ไมค์และกด **Allow while using the app**; พูดสั้น ๆ แล้วตรวจ transcript/API response
3. ปิดสิทธิ์จาก Android Settings แล้วลองซ้ำ เพื่อยืนยันว่ามีข้อความบอกทางเปิดสิทธิ์ใหม่
4. เปิดกล้อง/เลือกภาพ, บันทึกภาพบิลลง `Documents/MotorBoy/`, แชร์ไฟล์ไป LINE และทดสอบสั่น/คัดลอก
5. เปิด APK เดิมด้วย เพื่อยืนยันว่าติดตั้งและทำงานคู่กันได้
