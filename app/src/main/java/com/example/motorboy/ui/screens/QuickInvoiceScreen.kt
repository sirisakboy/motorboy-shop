package com.example.motorboy.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.motorboy.data.model.InvoiceItem
import com.example.motorboy.theme.*
import java.text.SimpleDateFormat
import java.util.*

@Composable
fun QuickInvoiceScreen(
    customerName: String,
    bikeModel: String,
    licensePlate: String,
    onSetCustomerInfo: (String, String, String) -> Unit,
    items: List<InvoiceItem>,
    totalAmount: Double,
    onAddItem: (String, Int, Double, Boolean) -> Unit,
    onRemoveItem: (String) -> Unit,
    onClearInvoice: () -> Unit,
    modifier: Modifier = Modifier
) {
    var showAddItemDialog by remember { mutableStateOf(false) }
    var showPreviewBillDialog by remember { mutableStateOf(false) }

    val partsTotal = items.filter { !it.isLabor }.sumOf { it.total }
    val laborTotal = items.filter { it.isLabor }.sumOf { it.total }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        // Customer Header Input Section
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                Text(
                    text = "📄 ข้อมูลออกใบเสร็จรับเงิน / ใบเสนอราคา",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(modifier = Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = customerName,
                        onValueChange = { onSetCustomerInfo(it, bikeModel, licensePlate) },
                        placeholder = { Text("ชื่อลูกค้า") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp)
                    )
                    OutlinedTextField(
                        value = licensePlate,
                        onValueChange = { onSetCustomerInfo(customerName, bikeModel, it) },
                        placeholder = { Text("ทะเบียนรถ") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp)
                    )
                }
                Spacer(modifier = Modifier.height(6.dp))
                OutlinedTextField(
                    value = bikeModel,
                    onValueChange = { onSetCustomerInfo(customerName, it, licensePlate) },
                    placeholder = { Text("รุ่นรถ เช่น Honda Wave 110i (2022)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp)
                )
            }
        }

        // Line Items List
        LazyColumn(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "รายการอะไหล่ & ค่าบริการ (${items.size})",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    TextButton(onClick = { showAddItemDialog = true }) {
                        Text("+ เพิ่มรายการ", color = RacingRed, fontWeight = FontWeight.Bold)
                    }
                }
            }

            if (items.isEmpty()) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "ยังไม่มีรายการอะไหล่หรือค่าแรง กด '+ เพิ่มรายการ'",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            items(items) { item ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = if (item.isLabor) "🔧 [ค่าแรง]" else "📦 [อะไหล่]",
                                    fontSize = 11.sp,
                                    color = if (item.isLabor) ElectricBlue else NeonYellow,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = item.name,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                            }
                            Text(
                                text = "จำนวน ${item.quantity} x ฿${item.unitPrice.toInt()}",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "฿${item.total.toInt()}",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Black,
                                color = NeonGreen
                            )
                            IconButton(
                                onClick = { onRemoveItem(item.id) },
                                modifier = Modifier.size(28.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Delete,
                                    contentDescription = "Delete",
                                    tint = RacingRed,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
            }
        }

        // Invoice Summary & Bill Actions
        Surface(
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 8.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("รวมค่าอะไหล่: ฿${partsTotal.toInt()}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("รวมค่าแรง: ฿${laborTotal.toInt()}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Spacer(modifier = Modifier.height(4.dp))
                Divider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.2f))
                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "ยอดรวมสุทธิ",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = "฿${totalAmount.toInt()}",
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Black,
                        color = RacingRed
                    )
                }

                Spacer(modifier = Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = onClearInvoice,
                        modifier = Modifier.weight(0.8f),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text("ล้างรายการ")
                    }
                    Button(
                        onClick = { showPreviewBillDialog = true },
                        modifier = Modifier
                            .weight(1.2f)
                            .testTag("preview_bill_button"),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
                    ) {
                        Icon(imageVector = Icons.Default.Receipt, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("ดูใบเสร็จ / แชร์บิล", color = Color.White)
                    }
                }
            }
        }
    }

    if (showAddItemDialog) {
        AddInvoiceItemDialog(
            onDismiss = { showAddItemDialog = false },
            onConfirm = { name, qty, price, isLabor ->
                onAddItem(name, qty, price, isLabor)
                showAddItemDialog = false
            }
        )
    }

    if (showPreviewBillDialog) {
        BillPreviewDialog(
            customerName = customerName,
            bikeModel = bikeModel,
            licensePlate = licensePlate,
            items = items,
            partsTotal = partsTotal,
            laborTotal = laborTotal,
            grandTotal = totalAmount,
            onDismiss = { showPreviewBillDialog = false }
        )
    }
}

@Composable
fun AddInvoiceItemDialog(
    onDismiss: () -> Unit,
    onConfirm: (name: String, qty: Int, price: Double, isLabor: Boolean) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var qtyText by remember { mutableStateOf("1") }
    var priceText by remember { mutableStateOf("") }
    var isLabor by remember { mutableStateOf(false) }

    val quickItems = listOf(
        Pair("น้ำมันเครื่อง 4T (0.8L)", 160.0),
        Pair("ไส้กรองอากาศ Wave", 120.0),
        Pair("หัวเทียน NGK", 90.0),
        Pair("ผ้าเบรกหน้า", 220.0),
        Pair("สายพาน CVT", 450.0),
        Pair("ล้างลิ้นเร่ง + รีเซ็ต ECM", 150.0),
        Pair("ค่าแรงเช็คระยะ / เปลี่ยนถ่าย", 80.0)
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("เพิ่มรายการในบิล", fontWeight = FontWeight.Bold) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilterChip(
                        selected = !isLabor,
                        onClick = { isLabor = false },
                        label = { Text("📦 อะไหล่") }
                    )
                    FilterChip(
                        selected = isLabor,
                        onClick = { isLabor = true },
                        label = { Text("🔧 ค่าแรงช่าง") }
                    )
                }

                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("ชื่อรายการ") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = qtyText,
                        onValueChange = { qtyText = it },
                        label = { Text("จำนวน") },
                        modifier = Modifier.weight(1f),
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = priceText,
                        onValueChange = { priceText = it },
                        label = { Text("ราคาต่อหน่วย") },
                        modifier = Modifier.weight(1.5f),
                        singleLine = true
                    )
                }

                Spacer(modifier = Modifier.height(4.dp))
                Text("เลือกด่วน:", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                LazyColumn(modifier = Modifier.heightIn(max = 120.dp)) {
                    items(quickItems) { (qName, qPrice) ->
                        Text(
                            text = "+ $qName (฿${qPrice.toInt()})",
                            fontSize = 12.sp,
                            color = RacingRed,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp)
                                .background(MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(6.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (name.isNotBlank()) {
                        val qty = qtyText.toIntOrNull() ?: 1
                        val price = priceText.toDoubleOrNull() ?: 0.0
                        onConfirm(name, qty, price, isLabor)
                    }
                },
                enabled = name.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Text("เพิ่ม", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("ยกเลิก") }
        }
    )
}

@Composable
fun BillPreviewDialog(
    customerName: String,
    bikeModel: String,
    licensePlate: String,
    items: List<InvoiceItem>,
    partsTotal: Double,
    laborTotal: Double,
    grandTotal: Double,
    onDismiss: () -> Unit
) {
    val clipboardManager = LocalClipboardManager.current
    val context = LocalContext.current
    val currentDate = SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.getDefault()).format(Date())

    val receiptText = buildString {
        appendLine("🏁 บอย อะไหล่ยนต์ (ช่างบอย หนองตาไก้) 🏁")
        appendLine("ใบเสร็จรับเงิน / บันทึกการซ่อม")
        appendLine("วันที่: $currentDate")
        appendLine("--------------------------------")
        if (customerName.isNotBlank()) appendLine("ลูกค้า: $customerName")
        if (bikeModel.isNotBlank()) appendLine("รุ่นรถ: $bikeModel")
        if (licensePlate.isNotBlank()) appendLine("ทะเบียน: $licensePlate")
        appendLine("--------------------------------")
        items.forEachIndexed { idx, itm ->
            appendLine("${idx + 1}. ${itm.name} x${itm.quantity} = ฿${itm.total.toInt()}")
        }
        appendLine("--------------------------------")
        appendLine("ค่าอะไหล่รวม: ฿${partsTotal.toInt()}")
        appendLine("ค่าแรงช่างรวม: ฿${laborTotal.toInt()}")
        appendLine("ยอดสุทธิ: ฿${grandTotal.toInt()} บาท")
        appendLine("--------------------------------")
        appendLine("ขอบคุณที่ไว้วางใจร้าน บอย อะไหล่ยนต์ ครับ!")
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("ใบเสร็จรับเงิน", fontWeight = FontWeight.Bold)
                IconButton(onClick = onDismiss) {
                    Icon(imageVector = Icons.Default.Close, contentDescription = "Close")
                }
            }
        },
        text = {
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = receiptText,
                        fontSize = 12.sp,
                        fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                        color = MaterialTheme.colorScheme.onSurface,
                        lineHeight = 18.sp
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    clipboardManager.setText(AnnotatedString(receiptText))
                    Toast.makeText(context, "คัดลอกข้อความใบเสร็จแล้ว พร้อมส่งต่อทางแชท", Toast.LENGTH_SHORT).show()
                },
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Icon(imageVector = Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("คัดลอกบิลส่งลูกค้า", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("ปิด") }
        }
    )
}
