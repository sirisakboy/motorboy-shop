package com.example.motorboy.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import com.example.motorboy.data.model.CustomerEntity
import com.example.motorboy.data.model.RepairRecordEntity
import com.example.motorboy.theme.*

@Composable
fun CustomerDatabaseScreen(
    customers: List<CustomerEntity>,
    repairRecords: List<RepairRecordEntity>,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    onAddCustomer: (name: String, phone: String, bikeModel: String, licensePlate: String, note: String) -> Unit,
    onAddRepairRecord: (customerId: Long, name: String, bikeModel: String, licensePlate: String, description: String, partsUsed: String, partsCost: Double, laborCost: Double) -> Unit,
    modifier: Modifier = Modifier
) {
    var showAddCustomerDialog by remember { mutableStateOf(false) }
    var selectedCustomerForHistory by remember { mutableStateOf<CustomerEntity?>(null) }
    var showAddRecordDialogForCustomer by remember { mutableStateOf<CustomerEntity?>(null) }

    Scaffold(
        floatingActionButton = {
            FloatingActionButton(
                onClick = { showAddCustomerDialog = true },
                containerColor = RacingRed,
                contentColor = Color.White,
                modifier = Modifier.testTag("add_customer_fab")
            ) {
                Icon(imageVector = Icons.Default.PersonAdd, contentDescription = "Add Customer")
            }
        },
        modifier = modifier.fillMaxSize()
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(MaterialTheme.colorScheme.background)
        ) {
            // Search Bar & Stats
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = onSearchQueryChange,
                        placeholder = { Text("ค้นหาชื่อลูกค้า, ทะเบียนรถ, เบอร์โทร...", fontSize = 13.sp) },
                        leadingIcon = {
                            Icon(imageVector = Icons.Default.Search, contentDescription = "Search", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        },
                        trailingIcon = {
                            if (searchQuery.isNotBlank()) {
                                IconButton(onClick = { onSearchQueryChange("") }) {
                                    Icon(imageVector = Icons.Default.Close, contentDescription = "Clear")
                                }
                            }
                        },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("customer_search_input")
                    )

                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "ลูกค้าทั้งหมด: ${customers.size} ราย | ประวัติการซ่อม: ${repairRecords.size} รายการ",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            // Customer List
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (customers.isEmpty()) {
                    item {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(32.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "ยังไม่พบข้อมูลลูกค้า กดปุ่ม + เพื่อเพิ่มลูกค้าใหม่",
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }

                items(customers) { customer ->
                    val customerRecords = repairRecords.filter { it.customerId == customer.id || it.licensePlate == customer.licensePlate }
                    CustomerCard(
                        customer = customer,
                        recordsCount = customerRecords.size,
                        onViewHistory = { selectedCustomerForHistory = customer },
                        onAddRecord = { showAddRecordDialogForCustomer = customer }
                    )
                }
            }
        }
    }

    // Add Customer Dialog
    if (showAddCustomerDialog) {
        AddCustomerDialog(
            onDismiss = { showAddCustomerDialog = false },
            onConfirm = { name, phone, bike, plate, note ->
                onAddCustomer(name, phone, bike, plate, note)
                showAddCustomerDialog = false
            }
        )
    }

    // Customer Repair History Modal
    selectedCustomerForHistory?.let { customer ->
        val history = repairRecords.filter { it.customerId == customer.id || it.licensePlate == customer.licensePlate }
        CustomerHistoryDialog(
            customer = customer,
            records = history,
            onDismiss = { selectedCustomerForHistory = null },
            onAddNewRecord = {
                selectedCustomerForHistory = null
                showAddRecordDialogForCustomer = customer
            }
        )
    }

    // Add Repair Record Dialog
    showAddRecordDialogForCustomer?.let { customer ->
        AddRepairRecordDialog(
            customer = customer,
            onDismiss = { showAddRecordDialogForCustomer = null },
            onConfirm = { desc, parts, partsCost, laborCost ->
                onAddRepairRecord(
                    customer.id,
                    customer.name,
                    customer.bikeModel,
                    customer.licensePlate,
                    desc,
                    parts,
                    partsCost,
                    laborCost
                )
                showAddRecordDialogForCustomer = null
            }
        )
    }
}

@Composable
fun CustomerCard(
    customer: CustomerEntity,
    recordsCount: Int,
    onViewHistory: () -> Unit,
    onAddRecord: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(RacingRed.copy(alpha = 0.15f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(text = "🏍️", fontSize = 16.sp)
                    }
                    Column {
                        Text(
                            text = customer.name,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            text = "📞 ${customer.phone}",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(NeonYellow.copy(alpha = 0.2f))
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = customer.licensePlate,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (MaterialTheme.colorScheme.background == GarageBgDark) NeonYellow else Color(0xFF92400E)
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "รุ่นรถ: ${customer.bikeModel}",
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface
            )

            if (customer.note.isNotBlank()) {
                Text(
                    text = "หมายเหตุ: ${customer.note}",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Spacer(modifier = Modifier.height(10.dp))
            Divider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.2f))
            Spacer(modifier = Modifier.height(8.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "ประวัติซ่อม ($recordsCount รายการ)",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(
                        onClick = onAddRecord,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text("+ บันทึกซ่อม", fontSize = 11.sp)
                    }

                    Button(
                        onClick = onViewHistory,
                        colors = ButtonDefaults.buttonColors(containerColor = RacingRed),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text("ดูประวัติ", fontSize = 11.sp, color = Color.White)
                    }
                }
            }
        }
    }
}

@Composable
fun AddCustomerDialog(
    onDismiss: () -> Unit,
    onConfirm: (name: String, phone: String, bike: String, plate: String, note: String) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var bike by remember { mutableStateOf("") }
    var plate by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("เพิ่มข้อมูลลูกค้าและรถ", fontWeight = FontWeight.Bold) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("ชื่อ-นามสกุล ลูกค้า") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text("เบอร์โทรศัพท์") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = bike,
                    onValueChange = { bike = it },
                    label = { Text("รุ่นรถ เช่น Honda Wave 110i") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = plate,
                    onValueChange = { plate = it },
                    label = { Text("เลขทะเบียนรถ เช่น 1กข 1234 กทม.") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text("หมายเหตุเพิ่มเติม") },
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (name.isNotBlank() && bike.isNotBlank()) {
                        onConfirm(name, phone, bike, plate, note)
                    }
                },
                enabled = name.isNotBlank() && bike.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Text("บันทึก", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("ยกเลิก")
            }
        }
    )
}

@Composable
fun AddRepairRecordDialog(
    customer: CustomerEntity,
    onDismiss: () -> Unit,
    onConfirm: (description: String, partsUsed: String, partsCost: Double, laborCost: Double) -> Unit
) {
    var description by remember { mutableStateOf("") }
    var partsUsed by remember { mutableStateOf("") }
    var partsCostText by remember { mutableStateOf("") }
    var laborCostText by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text("บันทึกการซ่อม", fontWeight = FontWeight.Bold)
                Text("${customer.name} - ${customer.bikeModel}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text("รายละเอียดงานซ่อม / อาการที่แก้") },
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = partsUsed,
                    onValueChange = { partsUsed = it },
                    label = { Text("อะไหล่ที่เปลี่ยน เช่น น้ำมันเครื่อง, กรอง") },
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = partsCostText,
                        onValueChange = { partsCostText = it },
                        label = { Text("ค่าอะไหล่ (บาท)") },
                        modifier = Modifier.weight(1f),
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = laborCostText,
                        onValueChange = { laborCostText = it },
                        label = { Text("ค่าแรง (บาท)") },
                        modifier = Modifier.weight(1f),
                        singleLine = true
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (description.isNotBlank()) {
                        val pCost = partsCostText.toDoubleOrNull() ?: 0.0
                        val lCost = laborCostText.toDoubleOrNull() ?: 0.0
                        onConfirm(description, partsUsed, pCost, lCost)
                    }
                },
                enabled = description.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Text("บันทึกประวัติ", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("ยกเลิก")
            }
        }
    )
}

@Composable
fun CustomerHistoryDialog(
    customer: CustomerEntity,
    records: List<RepairRecordEntity>,
    onDismiss: () -> Unit,
    onAddNewRecord: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(customer.name, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Text("${customer.bikeModel} (${customer.licensePlate})", fontSize = 12.sp, color = RacingRed)
                }
                IconButton(onClick = onDismiss) {
                    Icon(imageVector = Icons.Default.Close, contentDescription = "Close")
                }
            }
        },
        text = {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 400.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (records.isEmpty()) {
                    item {
                        Text(
                            text = "ยังไม่มีประวัติการซ่อมสำหรับรถคันนี้",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                items(records) { record ->
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = record.description,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = "฿${record.totalCost.toInt()}",
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Black,
                                    color = NeonYellow
                                )
                            }
                            if (record.partsUsed.isNotBlank()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "อะไหล่: ${record.partsUsed}",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = "ค่าอะไหล่ ฿${record.partsCost.toInt()} | ค่าแรง ฿${record.laborCost.toInt()}",
                                    fontSize = 11.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Text(
                                    text = record.status,
                                    fontSize = 11.sp,
                                    color = NeonGreen,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onAddNewRecord,
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Text("+ เพิ่มรายการซ่อมใหม่", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("ปิด")
            }
        }
    )
}
