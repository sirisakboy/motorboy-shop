import java.util.Properties
import java.io.FileInputStream

// MotorBoy Android = WebView shell (v2)
// เวอร์ชัน native Compose เดิมพังเพราะ data layer ถูกลบ (509ccb9) และซ้ำซ้อนกับเว็บแอป
// ตอนนี้ทั้งแอปคือ WebView เปิดเว็บ MotorBoy — ได้ฟีเจอร์ใหม่ทันทีโดยไม่ต้องออก APK ใหม่
// และไม่มี dependency ภายนอกเลย (framework API ล้วน) ลดพื้นผิว build พัง
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

val envFile = rootProject.file(".env")
val envProps = Properties()
if (envFile.exists()) {
    envProps.load(FileInputStream(envFile))
}

// ที่อยู่เว็บของร้าน — ตั้งตอน build ผ่าน env SHOP_WEB_URL หรือ .env ก็ได้
// ถ้าไม่ตั้ง แอปจะเปิดหน้าจอให้พิมพ์ที่อยู่เองครั้งแรก (บันทึกในเครื่อง)
val shopWebUrl: String = System.getenv("SHOP_WEB_URL")
    ?: envProps.getProperty("SHOP_WEB_URL")
    ?: ""

android {
    namespace = "com.example.motorboy"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.aistudio.motorboy.rxmtkp"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "3.0-webview-pwa"

        buildConfigField("String", "SHOP_WEB_URL", "\"$shopWebUrl\"")
    }

    signingConfigs {
        getByName("debug") {
            val keystoreFile = file("${rootDir}/debug.keystore")
            if (keystoreFile.exists()) {
                storeFile = keystoreFile
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions {
        jvmTarget = "21"
    }
    buildFeatures {
        buildConfig = true
    }
}

// WebView shell ใช้แต่ framework API — ไม่ต้องการไลบรารีภายนอก
dependencies {}
