package com.example.motorboy

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.PermissionRequest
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

/**
 * MotorBoy WebView shell (v2)
 *
 * แอป Android ตัวนี้เดิมเป็น native Compose ที่พังหลัง data layer ถูกลบ (คอมมิต 509ccb9)
 * ตามมติเจ้าของร้าน: ถอด native ออก แล้วใช้ WebView เปิดเว็บแอป MotorBoy แทน —
 * ได้ฟีเจอร์ใหม่ทันทีที่ฝั่งเว็บ deploy โดยไม่ต้องออก APK ใหม่ และโค้ดเหลือไฟล์เดียว
 *
 * ที่อยู่เว็บ:
 *  1) ถ้า build ด้วย env SHOP_WEB_URL (หรือ .env) → เปิดเองอัตโนมัติ
 *  2) ถ้าไม่ตั้ง → ครั้งแรกมีหน้าจอให้พิมพ์ที่อยู่เอง (บันทึกใน SharedPreferences)
 *
 * สิทธิ์ไมค์/กล้อง: หน้าเว็บใช้ speech recognition + ถ่ายรูปวินิฉัยด้วย AI —
 * shell อนุญาต PermissionRequest ของ WebView อัตโนมัติเมื่อ Android อนุญาตแล้ว
 */
class MainActivity : Activity() {

    companion object {
        private const val PREFS_NAME = "motorboy_shell"
        private const val KEY_URL = "shop_web_url"
        private const val REQ_FILE_PICKER = 1001
        private const val REQ_PERMISSIONS = 1002
        private const val BG_DARK = "#050507"
        private const val CARD_DARK = "#151B24"
        private const val TEXT_MUTED = "#B6BEC9"
        private const val TEXT_FAINT = "#7E8794"
        private const val DANGER = "#FF3355"
        private const val PRIMARY = "#8A2BE2"
    }

    private lateinit var root: FrameLayout
    private var webView: WebView? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null

    private val prefs by lazy { getSharedPreferences(PREFS_NAME, MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        root = FrameLayout(this)
        root.setBackgroundColor(Color.parseColor(BG_DARK))
        setContentView(root)

        ensureRuntimePermissions()

        val saved = prefs.getString(KEY_URL, null)
        val startUrl = if (!saved.isNullOrBlank()) saved else BuildConfig.SHOP_WEB_URL
        if (startUrl.isNullOrBlank()) {
            showSetupScreen()
        } else {
            showWebScreen(startUrl)
        }
    }

    // ---------- หน้าตั้งค่าครั้งแรก: พิมพ์ที่อยู่เว็บของร้าน ----------

    private fun showSetupScreen() {
        destroyWebView()
        root.removeAllViews()

        val col = verticalCenteredColumn()

        col.addView(textView("MotorBoy", 24f, Color.WHITE, bold = true), columnLp(dp(6f)))
        col.addView(textView("ผู้ช่วยช่างซ่อมมอเตอร์ไซค์", 14f, Color.parseColor(TEXT_MUTED)), columnLp(dp(24f)))
        col.addView(
            textView("พิมพ์ที่อยู่เว็บของร้าน (เช่น https://your-shop.example.com) แล้วกดบันทึก", 14f, Color.parseColor(TEXT_MUTED)),
            columnLp(dp(14f))
        )

        val input = EditText(this)
        input.hint = "https://…"
        input.setTextColor(Color.WHITE)
        input.setHintTextColor(Color.parseColor(TEXT_FAINT))
        input.setBackgroundColor(Color.parseColor(CARD_DARK))
        input.setPadding(dp(14f), dp(12f), dp(14f), dp(12f))
        input.isSingleLine = true
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        col.addView(input, columnLp(dp(18f)))

        col.addView(button("บันทึกแล้วเปิดใช้งาน", PRIMARY) {
            val url = normalizeUrl(input.text.toString().trim())
            if (url == null) {
                toast("ที่อยู่เว็บไม่ถูกต้อง ต้องเป็น http:// หรือ https:// และระบุโดเมน")
            } else {
                prefs.edit().putString(KEY_URL, url).apply()
                showWebScreen(url)
            }
        }, columnLp(dp(8f)))

        col.addView(button("ล้างค่าที่บันทึกไว้", CARD_DARK) {
            prefs.edit().remove(KEY_URL).apply()
            toast("ล้างค่าแล้ว พิมพ์ที่อยู่ใหม่ได้เลย")
        }, columnLp(0f))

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

    // ---------- หน้าเว็บหลัก ----------

    @SuppressLint("SetJavaScriptEnabled")
    private fun showWebScreen(url: String) {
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

        wv.setBackgroundColor(Color.parseColor(BG_DARK))

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val target = request?.url ?: return false
                val scheme = target.scheme
                if (scheme == "http" || scheme == "https") return false // เปิดใน WebView ต่อ
                // ลิงก์นอกเว็บ เช่น tel:, mailto:, maps — ส่งให้ระบบจัดการ
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, target))
                    true
                } catch (_: ActivityNotFoundException) {
                    true
                }
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                if (request?.isForMainFrame == true) {
                    showErrorScreen("เปิด $url ไม่สำเร็จ", "เช็กอินเทอร์เน็ตหรือที่อยู่เว็บ แล้วลองใหม่อีกครั้ง")
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                // หน้าเว็บขอใช้ไมค์/กล้อง (โหมดเสียง, ถ่ายรูปวินิจฉัย AI)
                if (ensureRuntimePermissions()) {
                    request.grant(request.resources)
                } else {
                    pendingPermissionRequest = request
                }
            }

            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = params?.createIntent()
                if (intent == null) {
                    filePathCallback = null
                    return false
                }
                return try {
                    startActivityForResult(intent, REQ_FILE_PICKER)
                    true
                } catch (_: ActivityNotFoundException) {
                    filePathCallback = null
                    false
                }
            }
        }

        root.addView(wv, matchParentLp())
        wv.loadUrl(url)
    }

    private fun showErrorScreen(title: String, detail: String) {
        destroyWebView()
        root.removeAllViews()

        val col = verticalCenteredColumn()
        col.addView(textView(title, 18f, Color.WHITE, bold = true), columnLp(dp(8f)))
        col.addView(textView(detail, 14f, Color.parseColor(TEXT_MUTED)), columnLp(dp(6f)))
        col.addView(textView("ตรวจว่าเว็บของร้าน deploy อยู่และเข้าถึงได้จากเครือข่ายนี้", 13f, Color.parseColor(DANGER)), columnLp(dp(22f)))

        col.addView(button("ลองใหม่", PRIMARY) {
            val url = prefs.getString(KEY_URL, null) ?: BuildConfig.SHOP_WEB_URL
            if (!url.isNullOrBlank()) showWebScreen(url) else showSetupScreen()
        }, columnLp(dp(10f)))

        col.addView(button("เปลี่ยนที่อยู่เว็บ", CARD_DARK) { showSetupScreen() }, columnLp(0f)))

        root.addView(col, matchParentLp())
    }

    // ---------- สิทธิ์ Android (ไมค์/กล้อง) ----------

    private fun ensureRuntimePermissions(): Boolean {
        val needed = arrayOf(android.Manifest.permission.RECORD_AUDIO, android.Manifest.permission.CAMERA)
            .filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        return if (needed.isEmpty()) {
            true
        } else {
            requestPermissions(needed.toTypedArray(), REQ_PERMISSIONS)
            false
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_PERMISSIONS) return
        val request = pendingPermissionRequest ?: return
        pendingPermissionRequest = null
        val allGranted = grantResults.isNotEmpty() &&
            grantResults.all { it == PackageManager.PERMISSION_GRANTED }
        if (allGranted) request.grant(request.resources) else request.deny()
    }

    // ---------- ผลเลือกไฟล์จากหน้าเว็บ (แนบรูป ฯลฯ) ----------

    @Deprecated("Framework callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_FILE_PICKER) {
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) {
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        if (resultCode != RESULT_OK) {
            callback.onReceiveValue(null)
            return
        }
        callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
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

    override fun onDestroy() {
        destroyWebView()
        super.onDestroy()
    }

    private fun destroyWebView() {
        webView?.let {
            it.stopLoading()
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
        col.setPadding(dp(30f), dp(30f), dp(30f), dp(30f))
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

    private fun button(label: String, bgColor: String, onClick: () -> Unit): Button {
        val b = Button(this)
        b.text = label
        b.setTextColor(Color.WHITE)
        b.setBackgroundColor(Color.parseColor(bgColor))
        b.isAllCaps = false
        b.setPadding(dp(18f), dp(12f), dp(18f), dp(12f))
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
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }
}
