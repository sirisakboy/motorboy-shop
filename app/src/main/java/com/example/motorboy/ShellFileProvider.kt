package com.example.motorboy

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File

/**
 * ตัวแจกไฟล์ของแอป (เขียนเองด้วย framework ล้วน — โปรเจกต์นี้ตั้งใจไม่มี dependency ภายนอก)
 *
 * ทำไมต้องมี: ตั้งแต่ Android 7 (API 24) ส่ง `file://` ข้ามแอปไม่ได้แล้ว (FileUriExposedException)
 * งาน 2 อย่างของแอปนี้จึงต้องมี `content://` ของตัวเอง:
 *  1) ถ่ายรูปจากในแอป — เว็บสั่ง input type=file accept="image/ *" capture="environment"
 *     หมายเหตุ: บรรทัดบนจงใจเว้นวรรคระหว่างทับกับดาว เพราะ Kotlin ให้ block comment "ซ้อนกัน" ได้
 *     ถ้าเขียน MIME glob ติดกันในคอมเมนต์ มันจะเปิดคอมเมนต์ซ้อน แล้วตัวปิดท้ายบล็อกจะไปปิดตัวซ้อน
 *     เหลือคอมเมนต์ตัวนอกไม่ถูกปิด = "Syntax error: Unclosed comment" และทั้งคลาส resolve ไม่ได้
 *     (เคยทำให้ CI บิลด์ APK พังมาแล้วทั้งไฟล์ — ด่าน scripts/check-android-shell.mjs คอยจับเรื่องนี้)
 *     ต้องส่ง URI ให้แอปกล้องเขียนไฟล์กลับมา (MediaStore.EXTRA_OUTPUT)
 *  2) แชร์รูปบิลเข้า LINE / Messenger ผ่าน ACTION_SEND
 *
 * ไฟล์ทั้งหมดอยู่ใน cacheDir/captures และอนุญาตเฉพาะชื่อไฟล์ตรง ๆ (กัน path traversal)
 */
class ShellFileProvider : ContentProvider() {

    companion object {
        private const val DIR = "captures"

        fun authorityFor(context: Context): String = "${context.packageName}.shellfile"

        /** สร้าง URI สำหรับให้แอปกล้องเขียนไฟล์ใหม่ (ไฟล์ยังไม่ต้องมีอยู่จริง) */
        fun newCaptureUri(context: Context, prefix: String, extension: String): Uri {
            val dir = File(context.cacheDir, DIR)
            if (!dir.exists()) dir.mkdirs()
            val safePrefix = prefix.replace(Regex("[^A-Za-z0-9_-]"), "")
            val name = "${safePrefix}_${System.currentTimeMillis()}.${extension.trimStart('.')}"
            return Uri.parse("content://${authorityFor(context)}/$DIR/$name")
        }

        /** URI สำหรับแชร์ไฟล์ที่มีอยู่แล้ว (คัดลอกลงแคชก่อน แล้วแจกให้แอปปลายทางอ่าน) */
        fun uriForFile(context: Context, file: File): Uri =
            Uri.parse("content://${authorityFor(context)}/$DIR/${file.name}")
    }

    override fun onCreate(): Boolean = true

    /** แปลง URI → ไฟล์จริง โดยห้ามหลุดออกจากโฟลเดอร์ captures เด็ดขาด */
    private fun fileFor(uri: Uri): File? {
        val context = context ?: return null
        val name = uri.lastPathSegment ?: return null
        if (name.isBlank() || name.contains('/') || name.contains('\\') || name.contains("..")) return null
        val dir = File(context.cacheDir, DIR)
        val file = File(dir, name)
        // กันชื่อแปลก ๆ ที่ resolve แล้วหลุดออกนอกโฟลเดอร์
        return if (file.canonicalPath.startsWith(dir.canonicalPath + File.separator)) file else null
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? {
        val file = fileFor(uri) ?: return null
        if (!file.exists()) return null
        val cursor = MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE))
        cursor.addRow(arrayOf<Any?>(file.name, file.length()))
        return cursor
    }

    override fun getType(uri: Uri): String {
        val ext = uri.lastPathSegment?.substringAfterLast('.', "")?.lowercase() ?: ""
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }

    /** แอปกล้องขอ mode "w"/"rw" — ต้องสร้างไฟล์ให้ได้ ไม่ใช่เปิดแบบอ่านอย่างเดียว */
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        val file = fileFor(uri) ?: return null
        val flags = when (mode) {
            "r" -> if (file.exists()) ParcelFileDescriptor.MODE_READ_ONLY else return null
            "w", "wt" -> ParcelFileDescriptor.MODE_WRITE_ONLY or
                ParcelFileDescriptor.MODE_CREATE or
                ParcelFileDescriptor.MODE_TRUNCATE
            "wa" -> ParcelFileDescriptor.MODE_WRITE_ONLY or
                ParcelFileDescriptor.MODE_CREATE or
                ParcelFileDescriptor.MODE_APPEND
            "rw", "rwt" -> ParcelFileDescriptor.MODE_READ_WRITE or
                ParcelFileDescriptor.MODE_CREATE
            else -> if (file.exists()) ParcelFileDescriptor.MODE_READ_ONLY else return null
        }
        return ParcelFileDescriptor.open(file, flags)
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int {
        val file = fileFor(uri) ?: return 0
        return if (file.exists() && file.delete()) 1 else 0
    }
}
