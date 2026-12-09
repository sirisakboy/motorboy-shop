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
        // 4 = รุ่นทำให้ฟีเจอร์มือถือใช้ได้จริง: ถ่ายรูปจากในแอป, บันทึก/แชร์ไฟล์ส่งออก,
        //     เว้นขอบจอ, ไม่รีโหลดตอนหมุนจอ (native speech bridge รุ่นเก่ายังอยู่แต่เว็บปัจจุบันไม่เรียก)
        // 5 = รุ่นตรวจซ้ำเชิงลึก: ล็อกสะพาน JS ให้เฉพาะเว็บร้าน, ลิงก์นอก/target=_blank เปิดเบราว์เซอร์จริง,
        //     WebView ตายแล้วไม่พังทั้งแอป, คืนสถานะหลังระบบฆ่า Activity, เมนูรีเฟรช/ล้างแคช (กด back ค้าง),
        //     ปิด auto-backup ข้อมูลลูกค้า และเพิ่ม VIBRATE สำหรับ haptics
        // 6 = ขอ CAMERA/RECORD_AUDIO เฉพาะตอนผู้ใช้เรียกฟีเจอร์, ไม่ขอตั้งแต่เปิดแอป,
        //     จำกัด WebView ให้ grant เฉพาะ audio/video ของ origin ร้านที่เชื่อถือได้
        // 7 = รวมคำขอ RECORD_AUDIO จาก WebView และ legacy native speech bridge ไม่ให้ dialog ซ้อนกัน;
        //     live speech ฝั่งเว็บปัจจุบันใช้ MediaRecorder + Workers AI และไม่เรียก bridge นี้
        // 8 = จำกัด WebView media permission ให้ตรง configured origin ทั้ง scheme/host/effective port
        versionCode = 8
        versionName = "8.0-microphone-origin-lock"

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
