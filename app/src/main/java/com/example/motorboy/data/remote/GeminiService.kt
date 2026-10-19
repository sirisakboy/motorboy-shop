package com.example.motorboy.data.remote

import android.util.Log
import com.example.motorboy.data.local.PrepopulatedData
import com.google.gson.Gson
import com.google.gson.JsonObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class GeminiService(
    private val defaultApiKey: String
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    private val gson = Gson()
    private val mediaTypeJson = "application/json; charset=utf-8".toMediaType()

    suspend fun analyzeMotorcycleIssue(
        userPrompt: String,
        bikeModel: String = "",
        customApiKey: String? = null
    ): String = withContext(Dispatchers.IO) {
        val apiKey = if (!customApiKey.isNullOrBlank()) customApiKey else defaultApiKey

        if (apiKey.isBlank()) {
            return@withContext generateOfflineMechanicDiagnosis(userPrompt, bikeModel)
        }

        try {
            val systemInstruction = """
                คุณคือ "น้องซิ่ง" ช่างสาวซิ่งและผู้ช่วย AI อัจฉริยะประจำร้าน "บอย อะไหล่ยนต์ (ช่างบอย หนองตาไก้)"
                เชี่ยวชาญการวิเคราะห์อาการเสีย รถมอเตอร์ไซค์ คาบูเรเตอร์ ระบบหัวฉีด PGM-FI / Y-MJET, สเปกแรงขันน็อต (Torque), ระยะตั้งวาล์ว, อาการสีหัวเทียน, ระบบชาร์จไฟ และรถมอเตอร์ไซค์ไฟฟ้า (E-Bike/EV)
                
                แนวทางการตอบ:
                1. ทักทายด้วยความเป็นกันเอง สไตล์ช่างสาวซิ่ง น่ารัก มั่นใจ มีสัญลักษณ์ 🏍️💨 หรือ 🔧⚙️
                2. สรุปสาเหตุที่เป็นไปได้ 2-3 ข้อตามหลักการช่างอย่างแม่นยำ
                3. ระบุขั้นตอนการตรวจเช็คทีละสเต็ป (Step-by-step) พร้อมบอกเครื่องมือที่ต้องใช้ (เช่น ดิจิตอลมัลติมิเตอร์, เกจวัดแรงดันปั๊มติ๊ก, ฟิลเลอร์เกจ)
                4. ให้ค่าสเปกมาตรฐานหากเกี่ยวข้อง (เช่น แรงขัน Nm, แรงดันปั๊มติ๊ก 3.0 Bar, โวลต์ไฟชาร์จ 13.5-14.8V)
                5. ปิดท้ายด้วยคำแนะนำความปลอดภัยและเตือนเรื่องการขันปอนด์
            """.trimIndent()

            val knowledgeSnippet = PrepopulatedData.KNOWLEDGE_ARTICLES.joinToString("\n") {
                "- ${it.title}: ${it.summary}"
            }

            val fullPrompt = """
                [ข้อมูลร้าน: บอย อะไหล่ยนต์ | รุ่นรถ: ${if (bikeModel.isNotBlank()) bikeModel else "ทั่วไป"}]
                [ฐานความรู้ช่าง]:
                $knowledgeSnippet

                [คำถาม/อาการจากช่าง]:
                $userPrompt
            """.trimIndent()

            val requestBodyJson = JsonObject().apply {
                val contentsArray = com.google.gson.JsonArray()
                val contentObj = JsonObject().apply {
                    val partsArray = com.google.gson.JsonArray()
                    val partObj = JsonObject().apply {
                        addProperty("text", "$systemInstruction\n\n$fullPrompt")
                    }
                    partsArray.add(partObj)
                    add("parts", partsArray)
                }
                contentsArray.add(contentObj)
                add("contents", contentsArray)
            }

            val request = Request.Builder()
                .url("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$apiKey")
                .post(requestBodyJson.toString().toRequestBody(mediaTypeJson))
                .build()

            val response = client.newCall(request).execute()
            val responseBody = response.body?.string()

            if (response.isSuccessful && !responseBody.isNullOrBlank()) {
                val jsonTree = gson.fromJson(responseBody, JsonObject::class.java)
                val candidates = jsonTree.getAsJsonArray("candidates")
                if (candidates != null && candidates.size() > 0) {
                    val firstCandidate = candidates.get(0).asJsonObject
                    val content = firstCandidate.getAsJsonObject("content")
                    val parts = content.getAsJsonArray("parts")
                    if (parts != null && parts.size() > 0) {
                        return@withContext parts.get(0).asJsonObject.get("text").asString
                    }
                }
            }

            Log.w("GeminiService", "API response error: ${response.code}, falling back to offline knowledge base.")
            return@withContext generateOfflineMechanicDiagnosis(userPrompt, bikeModel)
        } catch (e: Exception) {
            Log.e("GeminiService", "Error calling Gemini API", e)
            return@withContext generateOfflineMechanicDiagnosis(userPrompt, bikeModel)
        }
    }

    private fun generateOfflineMechanicDiagnosis(prompt: String, bikeModel: String): String {
        val lower = prompt.lowercase()

        // 1. Check for FI Code lookup
        val codeMatch = Regex("(โค้ด|code|ไฟกะพริบ|ไฟกระพริบ|รหัส)\\s*(\\d+)", RegexOption.IGNORE_CASE).find(prompt)
        if (codeMatch != null) {
            val codeNum = codeMatch.groupValues[2].toIntOrNull()
            val matchedFi = PrepopulatedData.FI_CODES.find { it.code == codeNum }
            if (matchedFi != null) {
                return """
                    🏍️💨 **น้องซิ่ง ถอดรหัสไฟเครื่องยนต์ FI Code ${matchedFi.code} (${matchedFi.brand}) ให้แล้วจ้า!**
                    
                    ⚙️ **เซนเซอร์ที่ตรวจพบ:** ${matchedFi.sensor}
                    ⚠️ **อาการผิดปกติ:** ${matchedFi.symptom}
                    
                    🔍 **จุดที่ต้องตรวจเช็คด่วน:**
                    ${matchedFi.checkPoints.joinToString("\n") { "• $it" }}
                    
                    🔧 **แนวทางแก้ไข:**
                    ${matchedFi.solution}
                    
                    💡 *เคล็ดลับช่างบอย:* หลังจากแก้ไขเสร็จ อย่าลืมใช้สายช็อตขั้ว DLC ลบโค้ดตุนในกล่อง ECM และรีเซ็ต TP ด้วยนะจ๊ะ!
                """.trimIndent()
            }
        }

        // 2. Check for Torque Specs (แรงขัน / ค่าปอนด์)
        if (lower.contains("แรงขัน") || lower.contains("ทอร์ค") || lower.contains("ปอนด์") || lower.contains("torque") || lower.contains("น็อตฝาสูบ")) {
            val matchedTorque = PrepopulatedData.TORQUE_SPECS.filter { 
                bikeModel.isNotBlank() && it.model.contains(bikeModel, ignoreCase = true) ||
                lower.contains("ฝาสูบ") && it.partName.contains("ฝาสูบ") ||
                lower.contains("ชาม") && it.partName.contains("ชาม") ||
                lower.contains("ล้อ") && it.partName.contains("ล้อ")
            }
            if (matchedTorque.isNotEmpty()) {
                val specsStr = matchedTorque.take(3).joinToString("\n\n") {
                    "📌 **${it.model} - ${it.partName}** (${it.boltSize})\n• แรงขัน: **${it.torqueNm}** (${it.torqueKgf})\n• คำแนะนำ: ${it.note}"
                }
                return """
                    ⚙️ **น้องซิ่ง กางตารางค่าแรงขันน็อต (Torque Spec) มาให้แล้วจ้า!**
                    
                    $specsStr
                    
                    🔧 *คำเตือนช่างบอย:* ขันตามสเปกศูนย์เพื่อป้องกันเกลียวรูด เสื้อสูบโก่ง หรือชามคลัตช์คลายตัวนะจ๊ะ 🏍️💨
                """.trimIndent()
            }
        }

        // 3. Check for Valve specs (ตั้งวาล์ว / ระยะห่างวาล์ว)
        if (lower.contains("วาล์ว") || lower.contains("ตั้งวาล์ว") || lower.contains("valve")) {
            return """
                🔧 **น้องซิ่ง สรุปตารางระยะตั้งวาล์วมาตรฐาน (ขณะเครื่องเย็น) จ้า!**
                
                • **Honda Wave 110i / Super Cub:** ไอดี 0.10 ± 0.02 mm / ไอเสีย 0.10 ± 0.02 mm
                • **Honda Wave 125i / MSX 125:** ไอดี 0.10 ± 0.02 mm / ไอเสีย 0.17 ± 0.02 mm
                • **Honda Scoopy-i / Click 110i:** ไอดี 0.16 ± 0.02 mm / ไอเสีย 0.25 ± 0.02 mm
                • **Honda PCX 150 / Click 150i:** ไอดี 0.10 ± 0.02 mm / ไอเสีย 0.24 ± 0.02 mm
                • **Honda PCX 160 / Click 160 (4 วาล์ว):** ไอดี 0.16 ± 0.02 mm / ไอเสีย 0.25 ± 0.02 mm
                • **Yamaha Grand Filano / Fazzio 125:** ไอดี 0.08 - 0.12 mm / ไอเสีย 0.22 - 0.26 mm
                • **Yamaha Aerox / NMAX 155 (VVA):** ไอดี 0.10 - 0.14 mm / ไอเสีย 0.21 - 0.25 mm
                
                💡 *เทคนิคสำคัญ:* หมุนเพลาข้อเหวี่ยงให้อยู่ที่จังหวะอัดสุด (มาร์ค T ตรงกับร่องแคร้ง) และใช้ฟิลเลอร์เกจสอดแบบมีความหนืดพอดีจ้า! 🏍️💨
            """.trimIndent()
        }

        // 4. Check for Spark plug (หัวเทียน)
        if (lower.contains("หัวเทียน") || lower.contains("spark plug") || lower.contains("สีหัวเทียน")) {
            return """
                🔥 **น้องซิ่ง วิเคราะห์สภาพสีหัวเทียนและระบบเผาไหม้ให้จ้า!**
                
                1. **สีน้ำตาลอ่อน / สีอิฐมอญแห้ง:** การเผาไหม้สมบูรณ์แบบ อัตราส่วนผสมน้ำมันกับอากาศพอดี (AFR ~ 14.7:1)
                2. **สีดำด้าน มีเขม่าแห้งจับ:** ส่วนผสมหนาเกินไป (Rich) เกิดจากกรองอากาศตัน, หัวฉีดฉีดหนา, โค้ด O2 เสีย
                3. **สีขาวซีด แห้งกรอบ:** ส่วนผสมบางเกินไป (Lean) ความร้อนสูง เสี่ยงลูกสูบทะลุ เช็คแรงดันปั๊มติ๊ก (ต้องได้ 3.0 Bar) หรือคอหรีดรั่ว
                4. **สีดำเปียกเยิ้มน้ำมันเครื่อง:** ซีลหมวกวาล์วรั่ว หรือแหวนลูกสูบหลวม น้ำมันเครื่องเล็ดลอดเข้าห้องเผาไหม้
                
                📏 *ระยะห่างเขี้ยวหัวเทียนมาตรฐาน:* 0.8 - 0.9 mm
            """.trimIndent()
        }

        // 5. Default rich mechanic response
        return """
            สวัสดีจ้า! น้องซิ่ง ช่างสาวประจำร้าน **บอย อะไหล่ยนต์** วิเคราะห์อาการให้แล้วนะจ๊ะ 🏍️💨
            
            ⚠️ **ประเมินสาเหตุเบื้องต้นสำหรับ ${if (bikeModel.isNotBlank()) bikeModel else "รถมอเตอร์ไซค์"}:**
            1. **ระบบน้ำมันเชื้อเพลิง:** แรงดันปั๊มติ๊กอาจตก (มาตรฐานต้องได้ 3.0 Bar / 43 PSI) หรือหัวฉีดเริ่มอุดตัน
            2. **ระบบจุดระเบิด & ระบบไฟ:** ตรวจสอบหัวเทียน เขี้ยวห่าง หรือคอยล์หัวเทียนเสื่อมสภาพ, แรงดันแบตเตอรี่ขณะกดสตาร์ทต้องไม่ต่ำกว่า 9.6V
            3. **ระบบไอดี & กำลังอัด:** กรองอากาศอุดตัน หรือวาล์วยัน/วาล์วรั่วกำลังอัดตก
            
            🔍 **ขั้นตอนการตรวจเช็คที่แนะนำ:**
            • สเต็ป 1: ตรวจเช็คโค้ดไฟเตือนเครื่องยนต์ FI บนหน้าปัด
            • สเต็ป 2: ต่อเกจวัดแรงดันปั๊มติ๊กขณะเปิดกุญแจและเร่งเครื่อง
            • สเต็ป 3: ถอดหัวเทียนอ่านสีการเผาไหม้ และวัดระยะตั้งวาล์ว
            
            มีคำถามเพิ่มเติมเรื่องเบอร์อะไหล่หรือสเปกแรงขันตัวไหน พิมพ์ถามน้องซิ่งได้ตลอดเลยนะจ๊ะ! ⚙️
        """.trimIndent()
    }
}
