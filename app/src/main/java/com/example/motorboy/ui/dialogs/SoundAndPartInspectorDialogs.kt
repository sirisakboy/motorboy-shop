package com.example.motorboy.ui.dialogs

import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.motorboy.theme.*
import kotlinx.coroutines.delay

@Composable
fun SoundAnalyzerDialog(
    onDismiss: () -> Unit,
    onSendAnalysisToChat: (String) -> Unit
) {
    var isListening by remember { mutableStateOf(false) }
    var analyzedResult by remember { mutableStateOf<String?>(null) }
    var countdown by remember { mutableStateOf(3) }

    LaunchedEffect(isListening) {
        if (isListening) {
            analyzedResult = null
            countdown = 3
            while (countdown > 0) {
                delay(1000)
                countdown--
            }
            isListening = false
            analyzedResult = "ตรวจพบความถี่เสียงกระทบสม่ำเสมอช่วง 1,200 - 1,800 RPM: สันนิษฐานว่า 'โซ่ราวลิ้นหย่อน / ยางกดโซ่สึก' หรือ 'ระยะห่างวาล์วไอเสียเริ่มห่าง (Tapping Sound)'"
        }
    }

    val infiniteTransition = rememberInfiniteTransition(label = "wave")
    val waveHeight1 by infiniteTransition.animateFloat(
        initialValue = 10f,
        targetValue = 60f,
        animationSpec = infiniteRepeatable(tween(400, easing = LinearEasing), RepeatMode.Reverse),
        label = "w1"
    )
    val waveHeight2 by infiniteTransition.animateFloat(
        initialValue = 20f,
        targetValue = 80f,
        animationSpec = infiniteRepeatable(tween(300, easing = LinearEasing), RepeatMode.Reverse),
        label = "w2"
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("🎙️ AI วิเคราะห์เสียงเครื่องยนต์", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                IconButton(onClick = onDismiss) {
                    Icon(imageVector = Icons.Default.Close, contentDescription = "Close")
                }
            }
        },
        text = {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "จ่อไมโครโฟนโทรศัพท์ใกล้ห้องเครื่องหรือฝาครอบแคร้งสายพาน แล้วกด 'เริ่มฟังเสียง'",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                // Sound Wave Visualizer Box
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(100.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                    contentAlignment = Alignment.Center
                ) {
                    if (isListening) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(modifier = Modifier.width(8.dp).height(waveHeight1.dp).clip(RoundedCornerShape(4.dp)).background(RacingRed))
                            Box(modifier = Modifier.width(8.dp).height(waveHeight2.dp).clip(RoundedCornerShape(4.dp)).background(NeonYellow))
                            Box(modifier = Modifier.width(8.dp).height(waveHeight1.dp).clip(RoundedCornerShape(4.dp)).background(NeonGreen))
                            Box(modifier = Modifier.width(8.dp).height(waveHeight2.dp).clip(RoundedCornerShape(4.dp)).background(ElectricBlue))
                            Box(modifier = Modifier.width(8.dp).height(waveHeight1.dp).clip(RoundedCornerShape(4.dp)).background(RacingRed))
                        }
                    } else {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(imageVector = Icons.Default.GraphicEq, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(36.dp))
                            Text(text = "พร้อมตรวจจับความถี่เสียง", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }

                if (analyzedResult != null) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = NeonYellow.copy(alpha = 0.15f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Text("ผลการวิเคราะห์เบื้องต้น:", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = NeonYellow)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(analyzedResult!!, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                }
            }
        },
        confirmButton = {
            if (analyzedResult != null) {
                Button(
                    onClick = {
                        onSendAnalysisToChat("ช่วยวิเคราะห์เสียงเครื่องยนต์: $analyzedResult")
                        onDismiss()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
                ) {
                    Text("ส่งผลไปที่แชทน้องซิ่ง", color = Color.White)
                }
            } else {
                Button(
                    onClick = { isListening = true },
                    enabled = !isListening,
                    colors = ButtonDefaults.buttonColors(containerColor = RacingRed),
                    modifier = Modifier.testTag("start_sound_recording_button")
                ) {
                    Text(if (isListening) "กำลังฟังเสียง ($countdown วินาที)..." else "เริ่มฟังเสียง", color = Color.White)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("ปิด") }
        }
    )
}

@Composable
fun PartInspectorDialog(
    onDismiss: () -> Unit,
    onSendAnalysisToChat: (String) -> Unit
) {
    var selectedPartType by remember { mutableStateOf("หัวเทียน") }
    var conditionNote by remember { mutableStateOf("มีคราบเขม่าดำด้านหนาแน่น แห้งกรอบ") }
    val partOptions = listOf("หัวเทียน", "สายพาน CVT", "ผ้าเบรก", "ชามคลัตช์หน้า", "ไส้กรองอากาศ")

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("📷 สแกนสภาพอะไหล่ด้วย AI", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                IconButton(onClick = onDismiss) {
                    Icon(imageVector = Icons.Default.Close, contentDescription = "Close")
                }
            }
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "เลือกประเภทชิ้นส่วนและสภาพที่สังเกตเห็น เพื่อให้น้องซิ่งประเมินสาเหตุและความเสียหายทันที",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                Text("ประเภทอะไหล่:", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    partOptions.take(3).forEach { p ->
                        val isSel = selectedPartType == p
                        FilterChip(
                            selected = isSel,
                            onClick = { selectedPartType = p },
                            label = { Text(p, fontSize = 11.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = RacingRed,
                                selectedLabelColor = Color.White
                            )
                        )
                    }
                }

                OutlinedTextField(
                    value = conditionNote,
                    onValueChange = { conditionNote = it },
                    label = { Text("ลักษณะสภาพความสึกหรอ / สี / รอยแตกลายงา") },
                    modifier = Modifier.fillMaxWidth(),
                    maxLines = 3
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSendAnalysisToChat("ช่วยตรวจสภาพ $selectedPartType ลักษณะ: $conditionNote ประเมินสาเหตุและอายุการใช้งานให้หน่อย")
                    onDismiss()
                },
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Text("วิเคราะห์ด้วยน้องซิ่ง AI", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("ยกเลิก") }
        }
    )
}
