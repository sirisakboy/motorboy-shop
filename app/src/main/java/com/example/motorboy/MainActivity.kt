package com.example.motorboy

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.text.InputType
import android.util.Base64
import android.view.Gravity
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/**
 * MotorBoy WebView shell (v3 — รุ่นทำให้ฟีเจอร์ในแอปมือถือใช้ได้จริง)
 *
 * ตัวแอปเป็น WebView เปิดเว็บ MotorBoy ของร้าน (ได้ตามมติเจ้าของร้าน: ได้ฟีเจอร์ใหม่ทันทีที่ฝั่งเว็บ deploy
 * โดยไม่ต้องออก APK ใหม่) แต่ WebView ของ Android **ไม่มี** API ที่เว็บแอปใช้อยู่หลายตัว
 * shell นี้จึงเติมส่วนที่ขาดให้ครบ โดยไม่เพิ่ม dependency ภายนอกเลย (framework ล้วน):
 *
 *  1) ถ่ายรูป/วิดีโอจากในแอป — เว็บสั่ง `capture="environment"` แต่ `FileChooserParams.createIntent()`
 *     มองข้าม capture เสมอ → ช่างต้องออกไปถ่ายด้วยแอปกล้องก่อนแล้วค่อยกลับมาเลือกรูป
 *     ตอนนี้เปิดกล้องให้ตรง ๆ (ผ่าน ShellFileProvider) และมี chooser ให้เลือกทั้งถ่ายใหม่/หยิบจากคลัง
 *  2) บันทึกไฟล์ส่งออก (รูปบิล PNG, JSON ความจำ AI) — WebView ไม่มี DownloadListener สำหรับ blob:/data:
 *     กดแล้วเงียบหายไปเฉย ๆ → รับผ่านสะพาน JS แล้วเขียนลง Download/MotorBoy ด้วย MediaStore
 *  3) แชร์ไฟล์เข้า LINE/Messenger — WebView ไม่มี Web Share API → ต่อ ACTION_SEND ให้จริง
 *  4) สั่งงานด้วยเสียง/โหมดมือเลอะ — เว็บติดตั้ง MediaRecorder + Cloudflare Workers AI Whisper shim
 *     เพื่อไม่พึ่ง provider รู้จำเสียงในเครื่อง; native SpeechRecognizer bridge ด้านล่างเป็น legacy เท่านั้น
 *  5) ตำแหน่งที่ตั้ง — ปฏิเสธเสมอตามนโยบายร้าน (ไม่ขอสิทธิ์นี้ตั้งแต่ใน manifest)
 *  6) เว้นขอบจอตาม system bars / display cutout (Android 15 บังคับ edge-to-edge)
 *     และตามขนาดตัวอักษรที่ผู้ใช้ตั้ง (textZoom) — หมุนจอแล้ว WebView ไม่รีโหลดงานหาย
 */
class MainActivity : Activity() {

    companion object {
        private const val PREFS_NAME = "motorboy_shell"
        private const val KEY_URL = "shop_web_url"
        private const val REQ_FILE_PICKER = 1001
        private const val REQ_WEB_PERMISSIONS = 1002
        private const val REQ_MIC_PERMISSION = 1004
        private const val REQ_STORAGE = 1003
        private const val REQ_OBD_BLUETOOTH = 1005
        private const val OBD_NUS_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
        private const val OBD_NUS_TX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
        private const val OBD_NUS_RX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
        private const val OBD_FFE0_SERVICE = "0000ffe0-0000-1000-8000-00805f9b34fb"
        private const val OBD_FFE1_CHARACTERISTIC = "0000ffe1-0000-1000-8000-00805f9b34fb"
        private const val OBD_FFF0_SERVICE = "0000fff0-0000-1000-8000-00805f9b34fb"
        private const val OBD_FFF1_CHARACTERISTIC = "0000fff1-0000-1000-8000-00805f9b34fb"
        private const val OBD_FFF2_CHARACTERISTIC = "0000fff2-0000-1000-8000-00805f9b34fb"
        private const val BG_DARK = "#050507"
        private const val CARD_DARK = "#151B24"
        private const val TEXT_MUTED = "#B6BEC9"
        private const val TEXT_FAINT = "#7E8794"
        private const val DANGER = "#FF3355"
        private const val PRIMARY = "#8A2BE2"
        private const val PENDING_PERMISSION = "__pending_permission__"
        private const val SHARED_DIR = "MotorBoy"
        private const val BRIDGE_NAME = "MotorBoyShell"
    }

    private lateinit var root: FrameLayout
    private var webView: WebView? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingWebPermissionResources: Array<String>? = null
    private val pendingMicrophonePermissionCallbacks = mutableListOf<(Boolean) -> Unit>()
    private var microphonePermissionRequestInFlight = false
    private val captureUris = mutableListOf<Uri>()

    // BLE is opt-in from the ECU scanner only. Android < 12 BLE discovery is intentionally not
    // enabled because it needs location permission, which this app does not request.
    private val obdHandler = Handler(Looper.getMainLooper())
    private val obdDiscoveredDevices = LinkedHashMap<String, BluetoothDevice>()
    private var pendingObdPermissionRequest = false
    private var obdScanCallback: ScanCallback? = null
    private var obdScanTimeout: Runnable? = null
    private var obdGatt: BluetoothGatt? = null
    private var obdWriteCharacteristic: BluetoothGattCharacteristic? = null
    private var obdNotifyCharacteristic: BluetoothGattCharacteristic? = null
    private var obdWriteWithoutResponse = false
    private var obdGattDeviceName = ""

    // เมนูของ shell (กดปุ่มย้อนกลับค้าง / ปุ่มเมนูของเครื่อง) + ตัวกันกดค้างซ้ำ
    private var shellMenu: AlertDialog? = null
    private var backLongPressHandled = false

    // บันทึกไฟล์ค้างไว้ตอนรอสิทธิ์ (Android 9 ลงไปเท่านั้น)
    private var pendingSave: Triple<String, String, ByteArray>? = null

    // สถานะการรู้จำเสียง (สั่งจากเว็บผ่านสะพาน JS)
    private var speechRecognizer: SpeechRecognizer? = null
    private var speechIntent: Intent? = null
    private var speechActive = false
    private var speechContinuous = false
    private var speechPartial = true
    private var pendingSpeechStart: JSONObject? = null

    private val prefs by lazy { getSharedPreferences(PREFS_NAME, MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        root = FrameLayout(this)
        root.setBackgroundColor(Color.parseColor(BG_DARK))
        setContentView(root)
        applySystemBarInsets()

        val saved = prefs.getString(KEY_URL, null)
        val startUrl = if (!saved.isNullOrBlank()) saved else BuildConfig.SHOP_WEB_URL
        if (startUrl.isNullOrBlank()) {
            showSetupScreen()
        } else if (savedInstanceState != null) {
            // ระบบฆ่า Activity ตอนแอปอยู่เบื้องหลัง → กลับมาแล้วได้หน้า/ฟอร์มเดิม ไม่ต้องเริ่มพิมพ์ใหม่
            showWebScreen(startUrl, savedInstanceState)
        } else {
            showWebScreen(startUrl)
        }
    }

    /**
     * เว้นขอบจอให้พ้นแถบสถานะ/แถบนำทาง/รอยบาก
     * Android 15 (targetSdk 35) บังคับ edge-to-edge — ถ้าไม่ทำ UI จะมุดใต้แถบระบบ
     * (ฝั่งเว็บตั้ง viewport-fit=cover + padding env(safe-area-inset-*) ไว้แล้ว แต่ WebView
     * รายงานค่า env() เป็น 0 เมื่อ shell กิน insets เอง — จึงต้องเว้นให้ที่นี่ชั้นหนึ่ง)
     */
    @Suppress("DEPRECATION")
    private fun applySystemBarInsets() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        } else {
            root.setOnApplyWindowInsetsListener { view, insets ->
                view.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom
                )
                insets
            }
        }
        root.requestApplyInsets()
    }

    // ---------- หน้าตั้งค่าครั้งแรก: พิมพ์ที่อยู่เว็บของร้าน ----------

    private fun showSetupScreen() {
        destroyWebView()
        root.removeAllViews()

        val col = verticalCenteredColumn()

        col.addView(textView("MotorBoy", 24f, Color.WHITE, bold = true), columnLp(dp(6f)))
        col.addView(textView("ผู้ช่วยช่างซ่อมมอเตอร์ไซค์", 14f, Color.parseColor(TEXT_MUTED)), columnLp(dp(20f)))
        col.addView(
            textView("พิมพ์ที่อยู่เว็บของร้าน (เช่น https://your-shop.example.com) แล้วกดบันทึก", 14f, Color.parseColor(TEXT_MUTED)),
            columnLp(dp(12f))
        )

        val input = EditText(this)
        input.hint = "https://…"
        input.setTextColor(Color.WHITE)
        input.setHintTextColor(Color.parseColor(TEXT_FAINT))
        input.setBackgroundColor(Color.parseColor(CARD_DARK))
        input.setPadding(dp(14f), dp(14f), dp(14f), dp(14f))
        input.isSingleLine = true
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        col.addView(input, columnLp(dp(16f)))

        col.addView(button("บันทึกแล้วเปิดใช้งาน", PRIMARY) {
            val raw = input.text.toString().trim()
            val url = normalizeUrl(raw)
            when {
                url == null -> toast("ที่อยู่เว็บไม่ถูกต้อง ต้องขึ้นต้นด้วย http:// หรือ https:// และระบุโดเมน")
                isBlockedCleartext(url) -> toast(
                    "Android บล็อก http:// ธรรมดาไว้ — ใช้ https:// หรือชื่อเครื่องในร้านแบบ .local (เช่น http://nas.local:8080)"
                )
                else -> {
                    prefs.edit().putString(KEY_URL, url).apply()
                    showWebScreen(url)
                }
            }
        }, columnLp(dp(8f)))

        col.addView(button("ล้างค่าที่บันทึกไว้", CARD_DARK) {
            prefs.edit().remove(KEY_URL).apply()
            toast("ล้างค่าแล้ว พิมพ์ที่อยู่ใหม่ได้เลย")
        }, columnLp(dp(18f)))

        col.addView(
            textView(
                "แอปของร้านส่วนใหญ่ใช้ https://motorboy-shop.pages.dev — ถ้าในร้านมี NAS ของตัวเอง\n" +
                    "ให้ใช้ชื่อเครื่องแบบ .local เพราะ Android ไม่อนุญาต http:// กับโดเมนทั่วไป\n\n" +
                    "กดปุ่มย้อนกลับค้างไว้ เรียกเมนู รีเฟรช/ล้างแคช/เปลี่ยนที่อยู่เว็บ ได้เสมอ",
                11f,
                Color.parseColor(TEXT_FAINT)
            ),
            columnLp(0)
        )

        root.addView(col, matchParentLp())
    }

    private fun normalizeUrl(raw: String): String? {
        if (raw.isBlank()) return null
        val withScheme =
            if (raw.startsWith("http://", true) || raw.startsWith("https://", true)) raw
            else "https://$raw"
        val uri = Uri.parse(withScheme)
        val host = uri.host
        return if (!host.isNullOrBlank() && (uri.scheme == "http" || uri.scheme == "https")) withScheme else null
    }

    /** http:// ที่ไม่ได้อยู่ในข่ายยกเว้นของ network_security_config (โดน Android บล็อกแน่นอน) */
    private fun isBlockedCleartext(url: String): Boolean {
        if (!url.startsWith("http://", true)) return false
        val host = Uri.parse(url).host?.lowercase() ?: return true
        val allowedSuffix = listOf(".local", ".localhost", ".lan", ".home", ".internal")
        return allowedSuffix.none { host == it.trimStart('.') || host.endsWith(it) }
    }

    // ---------- หน้าเว็บหลัก ----------

    @SuppressLint("SetJavaScriptEnabled")
    private fun showWebScreen(url: String, restoreState: Bundle? = null) {
        destroyWebView()
        root.removeAllViews()

        val wv = WebView(this)
        webView = wv

        val s = wv.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true                    // เว็บแอปเก็บข้อมูลร้านใน localStorage
        s.databaseEnabled = true
        s.mediaPlaybackRequiresUserGesture = false    // ให้ TTS/เสียงตอบของ AI ทำงานทันที
        s.loadWithOverviewMode = true
        s.useWideViewPort = true
        s.setSupportZoom(true)
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.cacheMode = WebSettings.LOAD_DEFAULT
        // ร้านซิงค์ความจำกับ NAS ในร้านผ่าน http://*.local ได้ (ตรงกับ connect-src ใน public/_headers)
        s.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        // ตัวหนังสือใหญ่ตามที่ตั้งไว้ในเครื่อง (ผู้ใช้งานบางคนสายตายาว/ทำงานกลางแดด)
        s.textZoom = fontScalePercent()
        // ผังอะไหล่แท้ต้องจีบซูมได้ — ยืนยันว่าเปิด multi-touch แม้เครื่องจะประกาศว่าไม่มี
        s.setSupportMultipleWindows(false)

        wv.setBackgroundColor(Color.parseColor(BG_DARK))
        wv.isNestedScrollingEnabled = true

        // สะพานให้เว็บเรียกความสามารถของเครื่องที่ WebView ไม่มี (ดู src/lib/androidShell.ts)
        wv.addJavascriptInterface(ShellBridge(), BRIDGE_NAME)

        wv.setDownloadListener { downloadUrl, _, _, _, _ ->
            if (downloadUrl.startsWith("http://", true) || downloadUrl.startsWith("https://", true)) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(downloadUrl)))
                } catch (_: ActivityNotFoundException) {
                    toast("ไม่มีแอปที่เปิดลิงก์ดาวน์โหลดนี้ได้")
                }
            } else {
                // blob:/data: — ชั้น androidShell.ts ฝั่งเว็บแปลงเป็นไฟล์และส่งมาให้ shell บันทึกแล้ว
                toast("ถ้าไฟล์ไม่ถูกบันทึก ให้ใช้ปุ่ม “แชร์” ส่งเข้า LINE แทน")
            }
        }

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val target = request?.url ?: return false
                val scheme = target.scheme
                // ลิงก์นอกเว็บ เช่น tel:, mailto:, maps:, line: — ส่งให้ระบบจัดการ
                if (scheme != "http" && scheme != "https") return openExternal(target)
                // target="_blank" / window.open — ถ้าโหลดทับใน shell ร้านจะหายไปทั้งหน้า
                // (และหน้านอกจะได้สะพาน JS ของแอปไปด้วย) จึงเปิดด้วยเบราว์เซอร์จริงของเครื่องแทน
                if (request.isForMainFrame == false) return openExternal(target)
                // คนละโฮสต์กับเว็บของร้าน (เช่นลิงก์ไปดูสินค้าที่ร้านปลายทาง) → เปิดข้างนอก
                // shell ต้องอยู่เว็บของร้านเสมอ: อัปเดตฟีเจอร์ได้ทันทีโดยไม่ต้องออก APK ใหม่
                if (!isAllowedHost(target)) return openExternal(target)
                return false // เว็บของร้านเอง → เปิดใน WebView ต่อ
            }

            /**
             * ตัวเรนเดอร์ของ WebView ตาย (เครื่องใกล้หมดหน่วยความจำ หรือ WebView อัปเดตตัวเอง)
             * ถ้าไม่คืน true ระบบจะปิดทั้งแอป — งานที่ช่างพิมพ์ค้างไว้หายหมด
             */
            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                if (view != null) {
                    // ห้ามเรียก destroy() กับ WebView ที่ตัวเรนเดอร์ตายไปแล้ว — ถอดออกจากจอแล้วทิ้งอ้างอิงพอ
                    try {
                        view.stopLoading()
                        view.removeJavascriptInterface(BRIDGE_NAME)
                    } catch (_: Exception) {
                    }
                    root.removeView(view)
                }
                if (webView === view) webView = null
                val url = prefs.getString(KEY_URL, null) ?: BuildConfig.SHOP_WEB_URL
                if (url.isNullOrBlank()) {
                    showSetupScreen()
                    return true
                }
                toast(
                    if (detail?.didCrash() == false) "WebView ถูกระบบเรียกคืน กำลังเปิดหน้าร้านใหม่ (ข้อมูลในเครื่องยังอยู่ครบ)"
                    else "หน้าเว็บขัดข้อง กำลังเปิดใหม่ให้ (ข้อมูลในเครื่องยังอยู่ครบ)"
                )
                showWebScreen(url)
                return true
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                if (request?.isForMainFrame == true) {
                    val offline = error?.errorCode == WebViewClient.ERROR_HOST_LOOKUP ||
                        error?.errorCode == WebViewClient.ERROR_CONNECT ||
                        error?.errorCode == WebViewClient.ERROR_TIMEOUT
                    showErrorScreen(
                        if (offline) "ยังต่อเน็ตไม่ได้" else "เปิด $url ไม่สำเร็จ",
                        if (offline) "เช็กสัญญาณเน็ต/Wi-Fi ของร้าน แล้วกดลองใหม่ — ข้อมูลในเครื่องยังอยู่ครบ"
                        else "เช็กอินเทอร์เน็ตหรือที่อยู่เว็บ แล้วลองใหม่อีกครั้ง"
                    )
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                handleWebPermissionRequest(request)
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                if (request != null && pendingPermissionRequest === request) {
                    pendingPermissionRequest = null
                    pendingWebPermissionResources = null
                }
            }

            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
                // นโยบายร้าน: ปิดฟีเจอร์ตำแหน่งที่ตั้งถาวร — ไม่ขอสิทธิ์นี้แม้ผู้ใช้จะกดอนุญาต
                callback?.invoke(origin, false, false)
                toast("แอปนี้ปิดการขอตำแหน่งที่ตั้งไว้ตามนโยบายร้าน (ข้อมูลรถ/ลูกค้าเก็บในเครื่อง)")
            }

            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                if (callback == null || params == null) {
                    filePathCallback = null
                    return false
                }
                captureUris.clear()

                val acceptTypes = (params.acceptTypes ?: emptyArray())
                    .filterNotNull()
                    .filter { it.isNotBlank() }
                val accept = acceptTypes.joinToString(",").lowercase()
                val wantsImage = accept.isEmpty() || accept.contains("image")
                val wantsVideo = accept.contains("video")
                val wantsAudioOnly = accept.contains("audio") && !wantsImage && !wantsVideo
                val wantsCamera = params.isCaptureEnabled || accept.contains("capture")

                val gallery = params.createIntent()
                if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    gallery.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                if (acceptTypes.isNotEmpty()) {
                    gallery.putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
                }

                val cameraIntents = mutableListOf<Intent>()
                if (wantsImage && !wantsAudioOnly) {
                    cameraIntents.add(createCaptureIntent(MediaStore.ACTION_IMAGE_CAPTURE, "IMG", "jpg"))
                }
                if (wantsVideo) {
                    cameraIntents.add(createCaptureIntent(MediaStore.ACTION_VIDEO_CAPTURE, "VID", "mp4"))
                }

                // เว็บขอกล้องมาตรง ๆ (input capture="environment") → เปิดกล้องทันที ไม่อ้อมไปคลังรูป
                // ถ้าเครื่องไม่มีแอปกล้อง จะตกลงมาที่หน้าเลือกไฟล์ด้านล่างแทน
                if (wantsCamera && cameraIntents.isNotEmpty()) {
                    try {
                        startActivityForResult(cameraIntents[0], REQ_FILE_PICKER)
                        return true
                    } catch (_: ActivityNotFoundException) {
                        captureUris.clear()
                    }
                }

                // ไม่ระบุ capture → ให้เลือกได้ทั้ง "ถ่ายใหม่" และ "หยิบจากคลัง/ไฟล์ในเครื่อง" ในหน้าเดียว
                val picker = if (cameraIntents.isEmpty()) {
                    gallery
                } else {
                    Intent(Intent.ACTION_CHOOSER).apply {
                        putExtra(Intent.EXTRA_INTENT, gallery)
                        putExtra(Intent.EXTRA_TITLE, "เลือกไฟล์ หรือถ่ายใหม่ด้วยกล้อง")
                        putExtra(Intent.EXTRA_INITIAL_INTENTS, cameraIntents.toTypedArray())
                    }
                }
                return try {
                    startActivityForResult(picker, REQ_FILE_PICKER)
                    true
                } catch (_: ActivityNotFoundException) {
                    filePathCallback = null
                    false
                }
            }
        }

        root.addView(wv, matchParentLp())
        // ถ้ามีสถานะเก่าที่ระบบเซฟไว้ ให้คืนหน้าเดิมก่อน (คืนไม่สำเร็จค่อยโหลดใหม่ — ไม่ปล่อยจอขาว)
        val restored = if (restoreState != null) {
            try {
                wv.restoreState(restoreState) != null
            } catch (_: Exception) {
                false
            }
        } else {
            false
        }
        if (!restored) wv.loadUrl(url)
    }

    /**
     * สร้าง intent ถ่ายรูป/วิดีโอ โดยส่งไฟล์กลับมาผ่าน ShellFileProvider (file:// ใช้ไม่ได้ตั้งแต่ Android 7)
     * จงใจไม่เช็ค resolveActivity — บน Android 11+ package visibility ทำให้ได้ null ทั้งที่มีแอปกล้องอยู่
     * (ประกาศ <queries> ไว้ใน manifest แล้ว และตัวเรียกใช้ try/catch ActivityNotFoundException แทน)
     */
    private fun createCaptureIntent(action: String, prefix: String, extension: String): Intent {
        val intent = Intent(action)
        val uri = ShellFileProvider.newCaptureUri(this, prefix, extension)
        intent.putExtra(MediaStore.EXTRA_OUTPUT, uri)
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        captureUris.add(uri)
        return intent
    }

    private fun showErrorScreen(title: String, detail: String) {
        destroyWebView()
        root.removeAllViews()

        val col = verticalCenteredColumn()
        col.addView(textView(title, 18f, Color.WHITE, bold = true), columnLp(dp(8f)))
        col.addView(textView(detail, 14f, Color.parseColor(TEXT_MUTED)), columnLp(dp(6f)))
        col.addView(
            textView("ตรวจว่าเว็บของร้าน deploy อยู่และเข้าถึงได้จากเครือข่ายนี้", 13f, Color.parseColor(DANGER)),
            columnLp(dp(20f))
        )

        col.addView(button("ลองใหม่", PRIMARY) {
            val retryUrl = prefs.getString(KEY_URL, null) ?: BuildConfig.SHOP_WEB_URL
            if (!retryUrl.isNullOrBlank()) showWebScreen(retryUrl) else showSetupScreen()
        }, columnLp(dp(8f)))

        col.addView(button("เปิดในเบราว์เซอร์แทน", CARD_DARK) {
            val openUrl = prefs.getString(KEY_URL, null) ?: BuildConfig.SHOP_WEB_URL
            if (openUrl.isNullOrBlank()) {
                toast("ยังไม่ได้บันทึกที่อยู่เว็บ")
            } else {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(openUrl)))
                } catch (_: ActivityNotFoundException) {
                    toast("ไม่พบเบราว์เซอร์ในเครื่องนี้")
                }
            }
        }, columnLp(dp(8f)))

        col.addView(button("เปลี่ยนที่อยู่เว็บ", CARD_DARK) { showSetupScreen() }, columnLp(0))

        root.addView(col, matchParentLp())
    }

    // ---------- สิทธิ์ Android (ไมค์/กล้อง/พื้นที่เก็บไฟล์สำหรับเครื่องเก่า) ----------

    private fun hasRuntimePermissions(required: Collection<String>): Boolean =
        required.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    /**
     * WebView getUserMedia และ native speech bridge รุ่นเก่าใช้ Android RECORD_AUDIO dialog กลางชุดเดียว
     * รวม callbacks ที่มาระหว่าง dialog เปิดอยู่ ไม่เปิด prompt ซ้อนหรือทำให้ฝั่งหนึ่งค้าง
     * เว็บปัจจุบันรู้จำเสียงผ่าน MediaRecorder + Workers AI และไม่ได้เรียก native bridge นี้
     */
    private fun requestMicrophonePermission(onResult: (Boolean) -> Unit) {
        val permission = Manifest.permission.RECORD_AUDIO
        if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) {
            onResult(true)
            return
        }

        pendingMicrophonePermissionCallbacks.add(onResult)
        if (microphonePermissionRequestInFlight) return

        microphonePermissionRequestInFlight = true
        try {
            requestPermissions(arrayOf(permission), REQ_MIC_PERMISSION)
        } catch (_: Exception) {
            microphonePermissionRequestInFlight = false
            val callbacks = pendingMicrophonePermissionCallbacks.toList()
            pendingMicrophonePermissionCallbacks.clear()
            callbacks.forEach { it(false) }
        }
    }

    private fun androidPermissionForWebResource(resource: String): String? = when (resource) {
        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
        else -> null
    }

    private fun grantAllowedWebResources(request: PermissionRequest, resources: Array<String>) {
        if (!isTrustedWebPermissionOrigin(request.origin)) {
            request.deny()
            return
        }
        val granted = resources.filter { resource ->
            androidPermissionForWebResource(resource)?.let { hasRuntimePermissions(listOf(it)) } == true
        }
        if (granted.size != resources.size || granted.isEmpty()) request.deny()
        else request.grant(granted.toTypedArray())
    }

    private fun clearPendingWebPermission(request: PermissionRequest, deny: Boolean) {
        if (pendingPermissionRequest !== request) return
        pendingPermissionRequest = null
        pendingWebPermissionResources = null
        if (deny) request.deny()
    }

    private fun finishWebPermissionRequest(request: PermissionRequest) {
        if (pendingPermissionRequest !== request) return
        val resources = pendingWebPermissionResources
        pendingPermissionRequest = null
        pendingWebPermissionResources = null
        if (resources == null) request.deny() else grantAllowedWebResources(request, resources)
    }

    private fun requestRemainingWebPermissions(request: PermissionRequest) {
        if (pendingPermissionRequest !== request) return
        val resources = pendingWebPermissionResources ?: run {
            clearPendingWebPermission(request, deny = true)
            return
        }
        if (!isTrustedWebPermissionOrigin(request.origin)) {
            clearPendingWebPermission(request, deny = true)
            return
        }

        val needed = resources.mapNotNull(::androidPermissionForWebResource)
            .filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
            .distinct()
        if (needed.isEmpty()) {
            finishWebPermissionRequest(request)
        } else if (Manifest.permission.RECORD_AUDIO in needed) {
            requestMicrophonePermission { microphoneGranted ->
                if (pendingPermissionRequest !== request) return@requestMicrophonePermission
                if (!microphoneGranted) clearPendingWebPermission(request, deny = true)
                else requestRemainingWebPermissions(request)
            }
        } else {
            // For this allowlist, the only remaining non-microphone capability is CAMERA.
            try {
                requestPermissions(needed.toTypedArray(), REQ_WEB_PERMISSIONS)
            } catch (_: Exception) {
                clearPendingWebPermission(request, deny = true)
            }
        }
    }

    /** WebView requests are default-deny and are scoped to the exact trusted shop origin. */
    private fun handleWebPermissionRequest(request: PermissionRequest) {
        val requested = request.resources.distinct()
        if (requested.isEmpty() || requested.any { androidPermissionForWebResource(it) == null } ||
            !isTrustedWebPermissionOrigin(request.origin)
        ) {
            request.deny()
            return
        }

        pendingPermissionRequest?.deny()
        pendingPermissionRequest = request
        pendingWebPermissionResources = requested.toTypedArray()
        requestRemainingWebPermissions(request)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted = grantResults.isNotEmpty() &&
            grantResults.all { it == PackageManager.PERMISSION_GRANTED }

        when (requestCode) {
            REQ_WEB_PERMISSIONS -> {
                val request = pendingPermissionRequest
                if (request != null) finishWebPermissionRequest(request)
            }

            REQ_MIC_PERMISSION -> {
                microphonePermissionRequestInFlight = false
                val microphoneGranted = hasRuntimePermissions(listOf(Manifest.permission.RECORD_AUDIO))
                val callbacks = pendingMicrophonePermissionCallbacks.toList()
                pendingMicrophonePermissionCallbacks.clear()
                callbacks.forEach { callback -> callback(microphoneGranted) }
            }

            REQ_STORAGE -> {
                val save = pendingSave
                pendingSave = null
                if (save != null && granted) {
                    val path = writeToPublicDownloads(save.first, save.second, save.third)
                    if (path != null) toast("บันทึกไฟล์แล้วที่ $path")
                    else toast("บันทึกไฟล์ไม่สำเร็จ ลองอีกครั้ง")
                } else if (save != null) {
                    toast("ยังไม่ได้ให้สิทธิ์เก็บไฟล์ — บันทึกไฟล์บน Android 9 ลงไปไม่ได้")
                }
            }

            REQ_OBD_BLUETOOTH -> {
                val pending = pendingObdPermissionRequest
                pendingObdPermissionRequest = false
                if (pending && granted && isTrustedShellPage()) {
                    startObdBleScan()
                } else if (pending) {
                    emitObdEvent("error", JSONObject().put("message", "ไม่ได้รับสิทธิ์ Bluetooth สำหรับสแกน OBD-II"))
                }
            }
        }
    }

    // ---------- ผลเลือกไฟล์/ถ่ายรูปจากหน้าเว็บ ----------

    @Deprecated("Framework callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_FILE_PICKER) {
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) {
            captureUris.clear()
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        if (resultCode != RESULT_OK) {
            captureUris.clear()
            callback.onReceiveValue(null)
            return
        }

        val clip = data?.clipData
        val direct = data?.data
        val result: Array<Uri>? = when {
            clip != null && clip.itemCount > 0 -> Array(clip.itemCount) { clip.getItemAt(it).uri }
            direct != null -> arrayOf(direct)
            else -> {
                // ถ่ายรูป/วิดีโอผ่าน intent ของ shell → ผลอยู่ในไฟล์ที่จองไว้ ไม่ใช่ใน data
                val shot = captureUris.firstOrNull { uriSize(it) > 0L }
                if (shot != null) arrayOf(shot) else null
            }
        }
        captureUris.clear()
        callback.onReceiveValue(result)
    }

    private fun uriSize(uri: Uri): Long = try {
        contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: 0L
    } catch (_: Exception) {
        0L
    }

    // ---------- บันทึก / แชร์ / คัดลอกไฟล์ที่เว็บส่งมา ----------

    private fun sanitizeFileName(raw: String): String {
        val cleaned = raw.replace(Regex("[\\\\/:*?\"<>|\u0000-\u001F]"), "_").trim().take(120)
        val name = if (cleaned.isBlank()) "motorboy-${System.currentTimeMillis()}" else cleaned
        return if (name.contains('.')) name else "$name.bin"
    }

    private fun guessMime(name: String): String {
        val ext = name.substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }

    /** บันทึกไฟล์ลงโฟลเดอร์ Downloads/MotorBoy — คืนข้อความบอกที่เก็บ หรือ PENDING_PERMISSION / null ถ้าพลาด */
    private fun saveToDownloads(name: String, mime: String, bytes: ByteArray): String? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, mime)
                    put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$SHARED_DIR")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
                resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return null
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                "Download/$SHARED_DIR/$name"
            } else {
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    pendingSave = Triple(name, mime, bytes)
                    runOnUiThread {
                        requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), REQ_STORAGE)
                    }
                    PENDING_PERMISSION
                } else {
                    writeToPublicDownloads(name, mime, bytes)
                }
            }
        } catch (e: Exception) {
            null
        }
    }

    @Suppress("DEPRECATION")
    private fun writeToPublicDownloads(name: String, mime: String, bytes: ByteArray): String? {
        return try {
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), SHARED_DIR)
            if (!dir.exists()) dir.mkdirs()
            val file = File(dir, name)
            FileOutputStream(file).use { it.write(bytes) }
            // ให้แอปคลังไฟล์/แกลเลอรีเห็นไฟล์ใหม่ทันที (Android 9 ลงไป)
            // ใช้ MediaScannerConnection ไม่ใช่ broadcast file:// — แบบหลังโดน FileUriExposedException
            MediaScannerConnection.scanFile(this, arrayOf(file.absolutePath), arrayOf(mime), null)
            "Download/$SHARED_DIR/$name"
        } catch (e: Exception) {
            null
        }
    }

    /** เขียนลงแคชของแอปเพื่อแจกให้แอปอื่นผ่าน content:// (แชร์รูปบิลเข้า LINE) */
    private fun stageInCache(name: String, bytes: ByteArray): File? {
        return try {
            val dir = File(cacheDir, "captures")
            if (!dir.exists()) dir.mkdirs()
            val file = File(dir, sanitizeFileName(name))
            FileOutputStream(file).use { it.write(bytes) }
            file
        } catch (e: Exception) {
            null
        }
    }

    // ---------- legacy SpeechRecognizer bridge (เว็บปัจจุบันใช้ CloudSpeechRecognition แทน) ----------

    private val recognitionListener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
            emitSpeech("start")
        }

        override fun onBeginningOfSpeech() {}

        // ชื่อจริงใน API คือ onRmsChanged (ตัวพิมพ์เล็ก ms) — เคยเขียน onRMSChanged แล้ว CI พังทั้งบิลด์:
        // "Class '<anonymous>' is not abstract and does not implement abstract member 'onRmsChanged'"
        override fun onRmsChanged(rmsdB: Float) {}

        override fun onBufferReceived(buffer: ByteArray?) {}

        override fun onEndOfSpeech() {}

        override fun onError(error: Int) {
            val code = when (error) {
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                SpeechRecognizer.ERROR_AUDIO -> "audio-capture"
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
                SpeechRecognizer.ERROR_SERVER,
                SpeechRecognizer.ERROR_CLIENT -> "service-not-allowed"
                else -> "aborted"
            }
            // โหมดมือเลอะ (continuous) เจอ "ไม่ได้ยินเสียง" เป็นเรื่องปกติ → ฟังใหม่เอง ไม่ให้โหมดหลุด
            if (speechActive && speechContinuous && code == "no-speech") {
                restartSpeech()
                return
            }
            speechActive = false
            emitSpeech("error", JSONObject().put("error", code).put("message", "ระบบรู้จำเสียงแจ้งข้อผิดพลาด (code $error)"))
            emitSpeech("end")
            destroySpeech()
        }

        override fun onResults(results: Bundle?) {
            val alts = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: arrayListOf()
            val conf = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
            val payload = JSONObject().put("alts", toJsonArray(alts))
            if (conf != null) payload.put("conf", toJsonArray(conf.toList()))
            emitSpeech("final", payload)
            if (speechActive && speechContinuous) {
                restartSpeech()
            } else {
                speechActive = false
                emitSpeech("end")
                destroySpeech()
            }
        }

        override fun onPartialResults(partialResults: Bundle?) {
            if (!speechPartial) return
            val alts = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: return
            if (alts.isEmpty()) return
            emitSpeech("partial", JSONObject().put("alts", toJsonArray(alts)))
        }

        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun toJsonArray(list: List<*>): JSONArray {
        val array = JSONArray()
        list.forEach { array.put(it) }
        return array
    }

    private fun startSpeechInternal(options: JSONObject) {
        if (!hasRuntimePermissions(listOf(Manifest.permission.RECORD_AUDIO))) {
            pendingSpeechStart = options
            requestMicrophonePermission { microphoneGranted ->
                val pendingSpeech = pendingSpeechStart
                pendingSpeechStart = null
                if (pendingSpeech == null) return@requestMicrophonePermission
                if (microphoneGranted) {
                    startSpeechInternal(pendingSpeech)
                } else {
                    emitSpeech("error", JSONObject().put("error", "not-allowed").put("message", "ยังไม่ได้ให้สิทธิ์ไมโครโฟน"))
                    emitSpeech("end")
                }
            }
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            emitSpeech(
                "error",
                JSONObject()
                    .put("error", "service-not-allowed")
                    .put("message", "native speech bridge รุ่นเก่าถูกเลิกใช้ — ใช้การฟังเสียงผ่าน Cloudflare Workers AI ในเว็บแทน")
            )
            emitSpeech("end")
            return
        }
        destroySpeech()
        speechContinuous = options.optBoolean("continuous", false)
        speechPartial = options.optBoolean("partial", true)
        val lang = options.optString("lang", "th-TH").ifBlank { "th-TH" }
        val maxAlts = options.optInt("maxAlts", 3).coerceIn(1, 5)

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, speechPartial)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, maxAlts)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
        }
        speechIntent = intent
        speechActive = true
        try {
            val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
            recognizer.setRecognitionListener(recognitionListener)
            speechRecognizer = recognizer
            recognizer.startListening(intent)
        } catch (e: Exception) {
            speechActive = false
            emitSpeech("error", JSONObject().put("error", "service-not-allowed").put("message", e.message ?: "เริ่มฟังไม่ได้"))
            emitSpeech("end")
        }
    }

    private fun restartSpeech() {
        val intent = speechIntent ?: return
        root.postDelayed({
            if (!speechActive) return@postDelayed
            try {
                speechRecognizer?.startListening(intent)
            } catch (e: Exception) {
                speechActive = false
                emitSpeech("error", JSONObject().put("error", "service-not-allowed").put("message", e.message ?: "ฟังต่อไม่ได้"))
                emitSpeech("end")
            }
        }, 250)
    }

    private fun stopSpeechInternal() {
        pendingSpeechStart = null
        speechActive = false
        try {
            speechRecognizer?.stopListening()
            speechRecognizer?.cancel()
        } catch (_: Exception) {
        }
        destroySpeech()
        emitSpeech("end")
    }

    private fun destroySpeech() {
        try {
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
    }

    /** ส่ง event กลับไปให้ชั้น androidShell.ts ฝั่งเว็บ (หน้าตาเหมือน SpeechRecognitionEvent) */
    private fun emitSpeech(type: String, extra: JSONObject? = null) {
        val payload = extra ?: JSONObject()
        try {
            payload.put("type", type)
        } catch (_: Exception) {
        }
        val js = "window.MotorBoyShellBridge&&window.MotorBoyShellBridge.onSpeechEvent(" +
            JSONObject.quote(payload.toString()) + ");"
        runOnUiThread { webView?.evaluateJavascript(js, null) }
    }

    // ---------- สะพาน JS: เว็บเรียกความสามารถของเครื่องที่ WebView ไม่มี ----------

    private inner class ShellBridge {
        @JavascriptInterface
        fun isShell(): Boolean = true

        @JavascriptInterface
        fun appVersion(): String = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"

        /** บันทึกไฟล์ที่เว็บส่งออก (รูปบิล PNG / JSON ความจำ AI) ลง Download/MotorBoy */
        @JavascriptInterface
        fun saveBase64File(name: String, mime: String, base64: String): String {
            if (!isTrustedShellPage()) return "ERROR"
            val bytes = try {
                Base64.decode(base64, Base64.DEFAULT)
            } catch (e: IllegalArgumentException) {
                return "ERROR"
            }
            val safeName = sanitizeFileName(name)
            val effectiveMime = if (mime.isBlank()) guessMime(safeName) else mime
            return when (val saved = saveToDownloads(safeName, effectiveMime, bytes)) {
                null -> "ERROR"
                PENDING_PERMISSION -> PENDING_PERMISSION
                else -> {
                    runOnUiThread { toast("บันทึกไฟล์แล้วที่ $saved") }
                    saved
                }
            }
        }

        /** แชร์ไฟล์เข้า LINE / Messenger / อีเมล (Web Share API ไม่มีใน WebView) */
        @JavascriptInterface
        fun shareBase64File(name: String, mime: String, base64: String, title: String, text: String): Boolean {
            if (!isTrustedShellPage()) return false
            val bytes = try {
                Base64.decode(base64, Base64.DEFAULT)
            } catch (e: IllegalArgumentException) {
                return false
            }
            val file = stageInCache(name, bytes) ?: return false
            val uri = ShellFileProvider.uriForFile(this@MainActivity, file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = if (mime.isBlank()) guessMime(file.name) else mime
                putExtra(Intent.EXTRA_STREAM, uri)
                if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
                if (text.isNotBlank()) putExtra(Intent.EXTRA_TEXT, text)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            return launchChooser(send, "แชร์ให้ลูกค้าผ่าน…")
        }

        @JavascriptInterface
        fun shareText(title: String, text: String, url: String): Boolean {
            if (!isTrustedShellPage()) return false
            val body = listOf(text, url).filter { it.isNotBlank() }.joinToString("\n")
            if (body.isBlank()) return false
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, body)
            }
            return launchChooser(send, "แชร์ผ่าน…")
        }

        /**
         * คัดลอกรูปเข้าคลิปบอร์ด (วางใน LINE ได้) — WebView ไม่มี navigator.clipboard.write
         * หมายเหตุ: เมธอดในสะพาน JS ทำงานบน thread ของ bridge ไม่ใช่ main thread
         * จึงห้ามพึ่ง runOnUiThread แบบ post แล้วคืนค่า (จะได้ค่าผิดเสมอ) — ClipboardManager
         * เรียกจาก thread ไหนก็ได้ ส่วน toast() ห่อ runOnUiThread ไว้ให้แล้วข้างใน
         */
        @JavascriptInterface
        fun copyImageBase64(name: String, mime: String, base64: String): Boolean {
            if (!isTrustedShellPage()) return false
            val bytes = try {
                Base64.decode(base64, Base64.DEFAULT)
            } catch (e: IllegalArgumentException) {
                return false
            }
            val file = stageInCache(name, bytes) ?: return false
            val uri = ShellFileProvider.uriForFile(this@MainActivity, file)
            return try {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val label = if (mime.isBlank()) "MotorBoy image" else "MotorBoy $mime"
                clipboard.setPrimaryClip(ClipData.newUri(contentResolver, label, uri))
                toast("คัดลอกรูปแล้ว — วางใน LINE/Messenger ได้เลย")
                true
            } catch (e: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun copyText(text: String): Boolean {
            if (!isTrustedShellPage()) return false
            return try {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("MotorBoy", text))
                toast("คัดลอกแล้ว")
                true
            } catch (e: Exception) {
                false
            }
        }

        /** โหมดมือเลอะ/คุยกับ AI ระหว่างชาร์จงาน — จอต้องไม่ดับกลางคัน */
        @JavascriptInterface
        fun keepScreenOn(on: Boolean) {
            if (!isTrustedShellPage()) return
            runOnUiThread {
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }

        /** เริ่มสแกนอะแดปเตอร์ BLE เฉพาะเมื่อช่างกดปุ่มในหน้าสแกน OBD-II */
        @JavascriptInterface
        fun obdConnect(): Boolean {
            if (!isTrustedShellPage()) return false
            runOnUiThread { beginObdBleConnection() }
            return true
        }

        /** ส่งคำสั่ง ELM327 ASCII; ตัวเว็บจำกัดคำสั่งเป็น AT/OBD ที่กำหนดไว้แล้ว */
        @JavascriptInterface
        fun obdWrite(text: String): Boolean {
            if (!isTrustedShellPage() || text.length > 64) return false
            return writeObdCommand(text)
        }

        @JavascriptInterface
        fun obdDisconnect() {
            if (!isTrustedShellPage()) return
            runOnUiThread {
                stopObdBleScan()
                closeObdGatt(emitEvent = false)
            }
        }

        @JavascriptInterface
        fun startSpeech(optionsJson: String): Boolean {
            // หน้านอกห้ามเปิดไมค์ผ่านแอปเด็ดขาด — บอกเว็บตรง ๆ ว่าไม่อนุญาต (ไม่เงียบหายไปเฉย ๆ)
            if (!isTrustedShellPage()) {
                emitSpeech(
                    "error",
                    JSONObject()
                        .put("error", "not-allowed")
                        .put("message", "หน้านี้ไม่ใช่เว็บของร้าน แอปจึงไม่เปิดไมค์ให้")
                )
                emitSpeech("end")
                return false
            }
            val options = try {
                JSONObject(optionsJson)
            } catch (e: Exception) {
                JSONObject()
            }
            runOnUiThread { startSpeechInternal(options) }
            return true
        }

        @JavascriptInterface
        fun stopSpeech() {
            runOnUiThread { stopSpeechInternal() }
        }
    }

    private data class ObdGattProfile(
        val writeCharacteristic: BluetoothGattCharacteristic,
        val notifyCharacteristic: BluetoothGattCharacteristic,
        val writeWithoutResponse: Boolean,
    )

    private fun emitObdEvent(type: String, extra: JSONObject = JSONObject()) {
        val payload = JSONObject().put("type", type)
        val keys = extra.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            if (key != "type") payload.put(key, extra.opt(key))
        }
        val js = "window.MotorBoyShellBridge&&window.MotorBoyShellBridge.onObdEvent&&window.MotorBoyShellBridge.onObdEvent(" +
            JSONObject.quote(payload.toString()) + ");"
        runOnUiThread { webView?.evaluateJavascript(js, null) }
    }

    private fun beginObdBleConnection() {
        if (!isTrustedShellPage()) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            emitObdEvent("error", JSONObject().put("message", "สแกน BLE โดยไม่ขอตำแหน่งได้ตั้งแต่ Android 12 (API 31) ขึ้นไป; แอปนี้จะไม่ขอสิทธิ์ตำแหน่ง"))
            return
        }
        val required = listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        if (!hasRuntimePermissions(required)) {
            pendingObdPermissionRequest = true
            try {
                requestPermissions(required.toTypedArray(), REQ_OBD_BLUETOOTH)
            } catch (_: Exception) {
                pendingObdPermissionRequest = false
                emitObdEvent("error", JSONObject().put("message", "เปิดคำขอสิทธิ์ Bluetooth ไม่สำเร็จ"))
            }
            return
        }
        startObdBleScan()
    }

    @SuppressLint("MissingPermission")
    private fun startObdBleScan() {
        stopObdBleScan()
        val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter = manager?.adapter
        if (adapter == null || !adapter.isEnabled) {
            emitObdEvent("error", JSONObject().put("message", "เปิด Bluetooth ของเครื่องก่อน แล้วลองเชื่อมต่อใหม่"))
            return
        }
        val scanner = adapter.bluetoothLeScanner
        if (scanner == null) {
            emitObdEvent("error", JSONObject().put("message", "เครื่องนี้ไม่มี BLE scanner ที่พร้อมใช้งาน"))
            return
        }

        obdDiscoveredDevices.clear()
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val device = result.device ?: return
                val address = try { device.address } catch (_: SecurityException) { return }
                if (!address.isNullOrBlank()) obdDiscoveredDevices[address] = device
            }

            override fun onScanFailed(errorCode: Int) {
                runOnUiThread {
                    stopObdBleScan()
                    emitObdEvent("error", JSONObject().put("message", "สแกน Bluetooth ไม่สำเร็จ (รหัส $errorCode)"))
                }
            }
        }
        obdScanCallback = callback
        try {
            scanner.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback)
            emitObdEvent("status", JSONObject().put("message", "กำลังค้นหาอะแดปเตอร์ BLE รอบตัว"))
            val timeout = Runnable { showObdDevicePicker() }
            obdScanTimeout = timeout
            obdHandler.postDelayed(timeout, 8_000L)
        } catch (error: SecurityException) {
            stopObdBleScan()
            emitObdEvent("error", JSONObject().put("message", "ไม่ได้รับสิทธิ์สแกน Bluetooth"))
        } catch (error: Exception) {
            stopObdBleScan()
            emitObdEvent("error", JSONObject().put("message", error.message ?: "เริ่มสแกน BLE ไม่สำเร็จ"))
        }
    }

    @SuppressLint("MissingPermission")
    private fun stopObdBleScan() {
        obdScanTimeout?.let { obdHandler.removeCallbacks(it) }
        obdScanTimeout = null
        val callback = obdScanCallback ?: return
        obdScanCallback = null
        try {
            val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            manager?.adapter?.bluetoothLeScanner?.stopScan(callback)
        } catch (_: Exception) {
        }
    }

    @SuppressLint("MissingPermission")
    private fun showObdDevicePicker() {
        stopObdBleScan()
        if (!isTrustedShellPage()) return
        val devices = obdDiscoveredDevices.values.toList()
        if (devices.isEmpty()) {
            emitObdEvent("error", JSONObject().put("message", "ไม่พบอะแดปเตอร์ BLE; เปิดอะแดปเตอร์และลองสแกนใกล้รถอีกครั้ง"))
            return
        }
        val labels = devices.map { device ->
            val name = try { device.name?.takeIf { it.isNotBlank() } } catch (_: SecurityException) { null }
            "${name ?: "อุปกรณ์ BLE"}  ••••${device.address.takeLast(4)}"
        }
        AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("เลือกอะแดปเตอร์ OBD-II")
            .setMessage("เลือกอะแดปเตอร์ BLE ที่ต่อกับรถคันนี้")
            .setItems(labels.toTypedArray()) { _, index ->
                devices.getOrNull(index)?.let(::connectObdGatt)
            }
            .setNegativeButton("ยกเลิก") { _, _ ->
                emitObdEvent("error", JSONObject().put("message", "ยกเลิกการเลือกอะแดปเตอร์"))
            }
            .setOnCancelListener {
                emitObdEvent("error", JSONObject().put("message", "ยกเลิกการเลือกอะแดปเตอร์"))
            }
            .show()
    }

    @SuppressLint("MissingPermission")
    private fun connectObdGatt(device: BluetoothDevice) {
        if (!isTrustedShellPage()) return
        closeObdGatt(emitEvent = false)
        obdGattDeviceName = try {
            device.name?.takeIf { it.isNotBlank() } ?: "BLE OBD ••••${device.address.takeLast(4)}"
        } catch (_: SecurityException) {
            "BLE OBD adapter"
        }
        emitObdEvent("status", JSONObject().put("message", "กำลังเชื่อมต่อ ${obdGattDeviceName}"))

        val callback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                if (gatt !== obdGatt) {
                    try { gatt.close() } catch (_: Exception) { }
                    return
                }
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    failObdGatt("เชื่อมต่อ GATT ไม่สำเร็จ (สถานะ $status)")
                    return
                }
                when (newState) {
                    BluetoothProfile.STATE_CONNECTED -> {
                        val started = try { gatt.discoverServices() } catch (_: SecurityException) { false }
                        if (!started) failObdGatt("เริ่มค้นหา BLE services ไม่สำเร็จ")
                    }
                    BluetoothProfile.STATE_DISCONNECTED -> {
                        runOnUiThread {
                            closeObdGatt(emitEvent = false)
                            emitObdEvent("disconnected", JSONObject().put("message", "อะแดปเตอร์ BLE ตัดการเชื่อมต่อ"))
                        }
                    }
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    failObdGatt("อ่าน BLE services ไม่สำเร็จ")
                    return
                }
                val profile = selectObdGattProfile(gatt)
                if (profile == null) {
                    failObdGatt("ไม่พบ BLE UART characteristic ที่รองรับ; รองรับ NUS/FFE0/FFF0 หรือ UART ที่มี write และ notify")
                    return
                }
                obdWriteCharacteristic = profile.writeCharacteristic
                obdNotifyCharacteristic = profile.notifyCharacteristic
                obdWriteWithoutResponse = profile.writeWithoutResponse
                val notifyEnabled = try {
                    gatt.setCharacteristicNotification(profile.notifyCharacteristic, true)
                } catch (_: SecurityException) {
                    false
                }
                if (!notifyEnabled) {
                    failObdGatt("เปิดการรับข้อมูลจากอะแดปเตอร์ไม่สำเร็จ")
                    return
                }

                val cccd = profile.notifyCharacteristic.getDescriptor(UUID.fromString("00002902-0000-1000-8000-00805f9b34fb"))
                if (cccd == null) {
                    runOnUiThread { emitObdConnected(device) }
                    return
                }
                val descriptorValue = if (
                    profile.notifyCharacteristic.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0 &&
                    profile.notifyCharacteristic.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY == 0
                ) BluetoothGattDescriptor.ENABLE_INDICATION_VALUE else BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                val descriptorStarted = try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        gatt.writeDescriptor(cccd, descriptorValue) == BluetoothStatusCodes.SUCCESS
                    } else {
                        @Suppress("DEPRECATION")
                        cccd.value = descriptorValue
                        @Suppress("DEPRECATION")
                        gatt.writeDescriptor(cccd)
                    }
                } catch (_: Exception) {
                    false
                }
                if (!descriptorStarted) failObdGatt("เปิด BLE notifications ไม่สำเร็จ")
            }

            override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
                if (descriptor.uuid == UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")) {
                    if (status == BluetoothGatt.GATT_SUCCESS) runOnUiThread { emitObdConnected(device) }
                    else failObdGatt("ตั้งค่า BLE notifications ไม่สำเร็จ")
                }
            }

            @Suppress("DEPRECATION")
            override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
                characteristic.value?.let { emitObdData(it) }
            }

            override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
                emitObdData(value)
            }

            override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    emitObdEvent("error", JSONObject().put("message", "ส่งข้อมูลไปอะแดปเตอร์ BLE ไม่สำเร็จ"))
                }
            }
        }

        try {
            obdGatt = device.connectGatt(this, false, callback, BluetoothDevice.TRANSPORT_LE)
            if (obdGatt == null) failObdGatt("เริ่มเชื่อมต่ออะแดปเตอร์ BLE ไม่สำเร็จ")
        } catch (error: SecurityException) {
            failObdGatt("ไม่ได้รับสิทธิ์เชื่อมต่อ Bluetooth")
        } catch (error: Exception) {
            failObdGatt(error.message ?: "เชื่อมต่ออะแดปเตอร์ BLE ไม่สำเร็จ")
        }
    }

    private fun selectObdGattProfile(gatt: BluetoothGatt): ObdGattProfile? {
        val services = try { gatt.services.orEmpty() } catch (_: Exception) { emptyList() }
        val ordered = services.sortedBy { service ->
            when (service.uuid.toString().lowercase()) {
                OBD_NUS_SERVICE -> 0
                OBD_FFE0_SERVICE -> 1
                OBD_FFF0_SERVICE -> 2
                else -> 3
            }
        }
        for (service in ordered) {
            val chars = service.characteristics
            val writers = chars.filter { char ->
                char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0 ||
                    char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0
            }
            val notifiers = chars.filter { char ->
                char.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0 ||
                    char.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0
            }
            if (writers.isEmpty() || notifiers.isEmpty()) continue
            val serviceId = service.uuid.toString().lowercase()
            val writer = when {
                serviceId == OBD_NUS_SERVICE -> writers.firstOrNull { it.uuid.toString().equals(OBD_NUS_TX, true) }
                serviceId == OBD_FFE0_SERVICE -> writers.firstOrNull { it.uuid.toString().equals(OBD_FFE1_CHARACTERISTIC, true) }
                serviceId == OBD_FFF0_SERVICE -> writers.firstOrNull { it.uuid.toString().equals(OBD_FFF1_CHARACTERISTIC, true) }
                else -> null
            } ?: writers.first()
            val notifier = when {
                serviceId == OBD_NUS_SERVICE -> notifiers.firstOrNull { it.uuid.toString().equals(OBD_NUS_RX, true) }
                serviceId == OBD_FFE0_SERVICE -> notifiers.firstOrNull { it.uuid.toString().equals(OBD_FFE1_CHARACTERISTIC, true) }
                serviceId == OBD_FFF0_SERVICE -> notifiers.firstOrNull { it.uuid.toString().equals(OBD_FFF2_CHARACTERISTIC, true) }
                else -> null
            } ?: notifiers.first()
            val duplex = if (serviceId != OBD_NUS_SERVICE) chars.firstOrNull { char ->
                (char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0 ||
                    char.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) &&
                    (char.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0 ||
                        char.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0)
            } else null
            val finalWriter = duplex ?: writer
            val finalNotifier = duplex ?: notifier
            val noResponse = finalWriter.properties and BluetoothGattCharacteristic.PROPERTY_WRITE == 0 &&
                finalWriter.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0
            return ObdGattProfile(finalWriter, finalNotifier, noResponse)
        }
        return null
    }

    private fun emitObdConnected(device: BluetoothDevice) {
        val address = try { device.address } catch (_: SecurityException) { "" }
        emitObdEvent("connected", JSONObject().put("name", obdGattDeviceName).put("address", address))
    }

    private fun emitObdData(bytes: ByteArray) {
        if (bytes.isEmpty()) return
        emitObdEvent("data", JSONObject().put("data", String(bytes, Charsets.US_ASCII)))
    }

    private fun failObdGatt(message: String) {
        runOnUiThread {
            closeObdGatt(emitEvent = false)
            emitObdEvent("error", JSONObject().put("message", message))
        }
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    private fun writeObdCommand(text: String): Boolean {
        val gatt = obdGatt ?: return false
        val characteristic = obdWriteCharacteristic ?: return false
        val payload = text.toByteArray(Charsets.US_ASCII)
        if (payload.isEmpty() || payload.size > 64) return false
        val writeType = if (obdWriteWithoutResponse) {
            BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        } else {
            BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        }
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                gatt.writeCharacteristic(characteristic, payload, writeType) == BluetoothStatusCodes.SUCCESS
            } else {
                @Suppress("DEPRECATION")
                characteristic.writeType = writeType
                @Suppress("DEPRECATION")
                characteristic.value = payload
                @Suppress("DEPRECATION")
                gatt.writeCharacteristic(characteristic)
            }
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    private fun closeObdGatt(emitEvent: Boolean) {
        val gatt = obdGatt
        obdGatt = null
        obdWriteCharacteristic = null
        obdNotifyCharacteristic = null
        obdWriteWithoutResponse = false
        if (gatt != null) {
            try { gatt.disconnect() } catch (_: Exception) { }
            try { gatt.close() } catch (_: Exception) { }
        }
        if (emitEvent) emitObdEvent("disconnected")
    }

    /**
     * เปิดหน้าเลือกแอปปลายทาง (แชร์ไฟล์/ข้อความ)
     * สะพาน JS ทำงานบน thread ของ bridge จึงต้องโยนขึ้น main thread ก่อน startActivity เสมอ
     * คืน true เมื่อส่งงานให้ระบบแล้ว (ถ้าเครื่องไม่มีแอปที่รับได้ จะขึ้น toast บอกผู้ใช้เอง)
     */
    private fun launchChooser(intent: Intent, title: String): Boolean {
        val chooser = Intent.createChooser(intent, title)
        val launch = {
            try {
                startActivity(chooser)
            } catch (_: ActivityNotFoundException) {
                toast("ไม่พบแอปที่แชร์ไฟล์ชนิดนี้ได้")
            } catch (_: Exception) {
                toast("แชร์ไม่สำเร็จ — ใช้ปุ่มบันทึกไฟล์แทนได้")
            }
        }
        if (isOnUiThread()) launch() else runOnUiThread { launch() }
        return true
    }

    private fun isOnUiThread(): Boolean = Looper.myLooper() == Looper.getMainLooper()

    // ---------- ความปลอดภัยของสะพาน JS / ลิงก์นอก / คืนสถานะ ----------

    /**
     * โฮสต์ที่ shell ยอมให้เปิดใน WebView = ที่อยู่เว็บที่บันทึกไว้ในเครื่อง หรือค่าที่ตั้งตอน build
     * (ยอมรวม subdomain ของโฮสต์นั้น เพราะ Cloudflare/NAS ในร้านอาจใช้ชื่อย่อย)
     */
    private fun allowedHosts(): List<String> {
        val hosts = mutableListOf<String>()
        prefs.getString(KEY_URL, null)?.let { raw -> Uri.parse(raw).host?.lowercase()?.let { hosts.add(it) } }
        if (BuildConfig.SHOP_WEB_URL.isNotBlank()) {
            Uri.parse(BuildConfig.SHOP_WEB_URL).host?.lowercase()?.let { hosts.add(it) }
        }
        return hosts.distinct()
    }

    private fun isAllowedHost(uri: Uri): Boolean {
        val host = uri.host?.lowercase() ?: return false
        return allowedHosts().any { allowed -> host == allowed || host.endsWith(".$allowed") }
    }

    /** Configured shop URLs (saved URL and build-time default) used as permission-origin allowlist. */
    private fun configuredWebPermissionOrigins(): List<Uri> = listOfNotNull(
        prefs.getString(KEY_URL, null),
        BuildConfig.SHOP_WEB_URL.takeIf { it.isNotBlank() },
    ).mapNotNull { raw ->
        try {
            Uri.parse(raw)
        } catch (_: Exception) {
            null
        }
    }

    /** Return the effective port so an omitted default port equals its explicit origin spelling. */
    private fun effectiveOriginPort(uri: Uri): Int? {
        val explicitPort = uri.port
        if (explicitPort >= 0) return explicitPort.takeIf { it <= 65535 }
        return when (uri.scheme?.lowercase()) {
            "https" -> 443
            "http" -> 80
            else -> null
        }
    }

    /**
     * Permission prompts are stricter than navigation: match the configured origin tuple
     * (scheme, host, and effective port), not merely a host or one of its subdomains.
     * HTTPS is required, except explicitly configured private LAN hostnames may use HTTP.
     */
    private fun isTrustedWebPermissionOrigin(origin: Uri): Boolean {
        val scheme = origin.scheme?.lowercase() ?: return false
        val host = origin.host?.lowercase() ?: return false
        if (origin.userInfo != null || host !in allowedHosts()) return false

        val schemeAllowed = when (scheme) {
            "https" -> true
            "http" -> listOf(".local", ".localhost", ".lan", ".home", ".internal")
                .any { suffix -> host == suffix.removePrefix(".") || host.endsWith(suffix) }
            else -> false
        }
        if (!schemeAllowed) return false

        val originPort = effectiveOriginPort(origin) ?: return false
        return configuredWebPermissionOrigins().any { configured ->
            configured.userInfo == null &&
                configured.scheme?.lowercase() == scheme &&
                configured.host?.lowercase() == host &&
                effectiveOriginPort(configured) == originPort
        }
    }

    /**
     * เช็คว่า "หน้าที่กำลังเปิดอยู่ตอนนี้" คือเว็บของร้านจริงไหม
     * สำคัญมาก: สะพาน JS ถูก inject ให้ทุกหน้าที่ WebView โหลด — ถ้าไม่กรอง
     * หน้านอก (ลิงก์โฆษณา/เว็บปลายทางที่กดออกไป) จะสั่งบันทึกไฟล์ แชร์ คัดลอก
     * หรือ "เปิดไมค์" ในชื่อแอปได้ จึงยอมให้เฉพาะโฮสต์ของร้านเท่านั้น
     */
    private fun isTrustedShellPage(): Boolean {
        val wv = webView ?: return false
        val current = wv.url ?: return false
        return try {
            isAllowedHost(Uri.parse(current))
        } catch (_: Exception) {
            false
        }
    }

    /** ส่งลิงก์ที่ไม่ใช่ของร้านให้ระบบเปิด (เบราว์เซอร์/โทร/อีเมล/LINE) */
    private fun openExternal(uri: Uri): Boolean {
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (_: ActivityNotFoundException) {
            toast("ไม่มีแอปที่เปิดลิงก์นี้ได้")
            true
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        // เซฟประวัติ/ฟอร์มที่ WebView มีไว้ — กลับเข้าแอปหลังระบบฆ่าทิ้งแล้วได้งานเดิม
        try {
            webView?.saveState(outState)
        } catch (_: Exception) {
        }
    }

    // ---------- เมนูของ shell: อัปเดต/ล้างแคช/เปลี่ยนที่อยู่เว็บ โดยไม่ต้องออก APK ใหม่ ----------

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            showShellMenu()
            return true
        }
        // กดปุ่มย้อนกลับค้าง (repeat ครั้งแรก) = เรียกเมนู shell
        if (keyCode == KeyEvent.KEYCODE_BACK && event != null && event.repeatCount == 1) {
            backLongPressHandled = true
            event.startTracking()
            showShellMenu()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean {
        // กลืน event ของการกดค้างไว้ ไม่งั้นจะกลายเป็น "ย้อนกลับ" ซ้ำตอนปล่อยนิ้ว
        if (keyCode == KeyEvent.KEYCODE_BACK && backLongPressHandled) {
            backLongPressHandled = false
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    /**
     * เมนูของ shell — เหตุผลที่มี: แอปนี้เป็น WebView เปิดเว็บของร้าน
     * ฝั่งเว็บ deploy เมื่อไร ช่างแค่กด "รีเฟรช" หรือ "ล้างแคชแล้วเปิดใหม่" ก็ได้เวอร์ชันล่าสุดทันที
     * ไม่ต้องบิลด์/ติดตั้ง APK ใหม่ (จะออก APK ใหม่เฉพาะตอนแก้สิทธิ์หรือความสามารถของ shell เอง)
     */
    private fun showShellMenu() {
        if (shellMenu?.isShowing == true) return
        val version = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"
        val urlNow = prefs.getString(KEY_URL, null) ?: BuildConfig.SHOP_WEB_URL
        val items = arrayOf(
            "รีเฟรชแอป (ดึงเวอร์ชันล่าสุดของร้าน)",
            "ล้างแคชแล้วเปิดใหม่ (หน้าเว็บค้างเวอร์ชันเก่า)",
            "เปลี่ยนที่อยู่เว็บของร้าน",
            "ปิดแอป",
            "shell v$version · ${if (urlNow.isNullOrBlank()) "ยังไม่บันทึกที่อยู่เว็บ" else urlNow}"
        )
        shellMenu = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("เมนูแอป MotorBoy")
            .setItems(items) { _, which ->
                when (which) {
                    0 -> {
                        val wv = webView
                        if (wv != null) wv.reload() else toast("ยังไม่มีหน้าเว็บให้รีเฟรช")
                    }
                    1 -> {
                        val wv = webView
                        if (wv != null) {
                            wv.clearCache(true)
                            wv.reload()
                            toast("ล้างแคชแล้วกำลังโหลดหน้าร้านใหม่")
                        } else {
                            val url = prefs.getString(KEY_URL, null) ?: BuildConfig.SHOP_WEB_URL
                            if (!url.isNullOrBlank()) showWebScreen(url) else showSetupScreen()
                        }
                    }
                    2 -> showSetupScreen()
                    3 -> finish()
                    else -> Unit
                }
            }
            .setNegativeButton("ปิดเมนู", null)
            .create()
        shellMenu?.show()
    }

    // ---------- ขนาดตัวอักษรตามที่ตั้งไว้ในเครื่อง ----------

    private fun fontScalePercent(): Int {
        val scale = resources.configuration.fontScale
        if (scale <= 0f) return 100
        return (scale * 100f).toInt().coerceIn(85, 150)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // ประกาศ configChanges ไว้ใน manifest แล้ว Activity จะไม่ถูกสร้างใหม่ —
        // จึงต้องปรับขนาดตัวอักษรใน WebView เองเมื่อผู้ใช้เปลี่ยนขนาดฟอนต์ของระบบ
        webView?.settings?.textZoom = fontScalePercent()
    }

    // ---------- ปุ่มย้อนกลับ / lifecycle ----------

    @Deprecated("Framework callback")
    override fun onBackPressed() {
        val wv = webView
        if (wv != null && wv.canGoBack()) {
            wv.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onPause() {
        webView?.onPause()
        super.onPause()
    }

    override fun onResume() {
        webView?.onResume()
        super.onResume()
    }

    override fun onStop() {
        // หยุดฟังก่อนเสมอ ไม่งั้นไมค์จะค้างทำงานอยู่เบื้องหลัง (กินแบต + ไฟไมค์ติดค้าง)
        if (speechActive) stopSpeechInternal()
        super.onStop()
    }

    override fun onDestroy() {
        pendingSpeechStart = null
        pendingMicrophonePermissionCallbacks.clear()
        microphonePermissionRequestInFlight = false
        pendingObdPermissionRequest = false
        stopObdBleScan()
        closeObdGatt(emitEvent = false)
        destroySpeech()
        destroyWebView()
        super.onDestroy()
    }

    private fun destroyWebView() {
        stopObdBleScan()
        closeObdGatt(emitEvent = false)
        pendingPermissionRequest?.deny()
        pendingPermissionRequest = null
        pendingWebPermissionResources = null
        webView?.let {
            it.stopLoading()
            it.removeJavascriptInterface(BRIDGE_NAME)
            root.removeView(it)
            it.destroy()
        }
        webView = null
    }

    // ---------- ตัวช่วย UI เล็กๆ (สร้าง view ในโค้ด ไม่ต้องมี XML layout) ----------

    private fun verticalCenteredColumn(): LinearLayout {
        val col = LinearLayout(this)
        col.orientation = LinearLayout.VERTICAL
        col.gravity = Gravity.CENTER_HORIZONTAL or Gravity.CENTER_VERTICAL
        col.setPadding(dp(26f), dp(28f), dp(26f), dp(28f))
        return col
    }

    private fun textView(text: String, sizeSp: Float, color: Int, bold: Boolean = false): TextView {
        val tv = TextView(this)
        tv.text = text
        tv.textSize = sizeSp
        tv.setTextColor(color)
        tv.gravity = Gravity.CENTER
        if (bold) tv.paint.isFakeBoldText = true
        return tv
    }

    /** ปุ่มสูงอย่างน้อย 48dp — เกณฑ์พื้นที่แตะของ Android (ช่างสวมถุงมือ/มือเลอะก็ยังกดถูก) */
    private fun button(label: String, bgColor: String, onClick: () -> Unit): Button {
        val b = Button(this)
        b.text = label
        b.setTextColor(Color.WHITE)
        b.setBackgroundColor(Color.parseColor(bgColor))
        b.isAllCaps = false
        b.minimumHeight = dp(48f)
        b.setPadding(dp(18f), dp(14f), dp(18f), dp(14f))
        b.setOnClickListener { onClick() }
        return b
    }

    private fun columnLp(bottomMarginPx: Int): LinearLayout.LayoutParams {
        val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        lp.bottomMargin = bottomMarginPx
        return lp
    }

    private fun matchParentLp(): FrameLayout.LayoutParams =
        FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

    private fun dp(value: Float): Int = (value * resources.displayMetrics.density + 0.5f).toInt()

    private fun toast(message: String) {
        runOnUiThread { Toast.makeText(this, message, Toast.LENGTH_LONG).show() }
    }
}
