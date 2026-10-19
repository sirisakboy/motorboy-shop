package com.example.motorboy.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.motorboy.data.model.InventoryEntity
import com.example.motorboy.theme.*

@Composable
fun InventoryScreen(
    inventoryList: List<InventoryEntity>,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    categoryFilter: String,
    onCategoryFilterChange: (String) -> Unit,
    onUpdateStock: (Long, Int) -> Unit,
    onAddInventoryItem: (partNo: String, name: String, category: String, categoryLabel: String, stock: Int, minThreshold: Int, unit: String, price: Double, location: String, models: String) -> Unit,
    onDeleteItem: (InventoryEntity) -> Unit,
    modifier: Modifier = Modifier
) {
    var showAddItemDialog by remember { mutableStateOf(false) }

    val categories = listOf(
        Pair("all", "ทั้งหมด"),
        Pair("oil", "🛢️ น้ำมันเครื่อง"),
        Pair("filters", "💨 กรองอากาศ"),
        Pair("transmission", "⚙️ สายพาน/เม็ด"),
        Pair("electrical", "⚡ ไฟ/หัวเทียน"),
        Pair("brakes", "🛑 เบรก"),
        Pair("fuel", "⛽ ปั๊มติ๊ก/หัวฉีด")
    )

    Scaffold(
        floatingActionButton = {
            FloatingActionButton(
                onClick = { showAddItemDialog = true },
                containerColor = RacingRed,
                contentColor = Color.White,
                modifier = Modifier.testTag("add_inventory_fab")
            ) {
                Icon(imageVector = Icons.Default.Add, contentDescription = "Add Item")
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
            // Search and Category Bar
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = onSearchQueryChange,
                        placeholder = { Text("ค้นหาชื่ออะไหล่, พาร์ทนัมเบอร์, รุ่นที่ใส่ได้...", fontSize = 13.sp) },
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
                            .testTag("inventory_search_input")
                    )

                    Spacer(modifier = Modifier.height(8.dp))
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        items(categories) { (id, label) ->
                            val isSelected = categoryFilter == id
                            FilterChip(
                                selected = isSelected,
                                onClick = { onCategoryFilterChange(id) },
                                label = { Text(label, fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = RacingRed,
                                    selectedLabelColor = Color.White
                                )
                            )
                        }
                    }
                }
            }

            // Inventory Items List
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(inventoryList) { item ->
                    InventoryItemCard(
                        item = item,
                        onIncrement = { onUpdateStock(item.id, item.stock + 1) },
                        onDecrement = { onUpdateStock(item.id, item.stock - 1) },
                        onDelete = { onDeleteItem(item) }
                    )
                }
            }
        }
    }

    if (showAddItemDialog) {
        AddInventoryDialog(
            onDismiss = { showAddItemDialog = false },
            onConfirm = { pNo, name, cat, catLabel, stock, minTh, unit, price, loc, models ->
                onAddInventoryItem(pNo, name, cat, catLabel, stock, minTh, unit, price, loc, models)
                showAddItemDialog = false
            }
        )
    }
}

@Composable
fun InventoryItemCard(
    item: InventoryEntity,
    onIncrement: () -> Unit,
    onDecrement: () -> Unit,
    onDelete: () -> Unit
) {
    val isLowStock = item.stock <= item.minThreshold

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
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = item.name,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    }
                    Text(
                        text = "รหัส: ${item.partNo} • ${item.location}",
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                if (isLowStock) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(RacingRed.copy(alpha = 0.15f))
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        Text("ใกล้หมด", fontSize = 10.sp, color = RacingRed, fontWeight = FontWeight.Bold)
                    }
                }
            }

            Spacer(modifier = Modifier.height(6.dp))
            if (item.compatibleModels.isNotBlank()) {
                Text(
                    text = "รุ่นที่รองรับ: ${item.compatibleModels}",
                    fontSize = 11.sp,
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
                    text = "฿${item.price.toInt()} / ${item.unit}",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Black,
                    color = NeonYellow
                )

                // Stock Controls (+ / -)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    FilledIconButton(
                        onClick = onDecrement,
                        colors = IconButtonDefaults.filledIconButtonColors(
                            containerColor = MaterialTheme.colorScheme.surfaceVariant
                        ),
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(imageVector = Icons.Default.Remove, contentDescription = "Decrease", tint = MaterialTheme.colorScheme.onSurface)
                    }

                    Text(
                        text = "${item.stock} ${item.unit}",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (isLowStock) RacingRed else MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.padding(horizontal = 4.dp)
                    )

                    FilledIconButton(
                        onClick = onIncrement,
                        colors = IconButtonDefaults.filledIconButtonColors(
                            containerColor = RacingRed
                        ),
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(imageVector = Icons.Default.Add, contentDescription = "Increase", tint = Color.White)
                    }
                }
            }
        }
    }
}

@Composable
fun AddInventoryDialog(
    onDismiss: () -> Unit,
    onConfirm: (partNo: String, name: String, category: String, categoryLabel: String, stock: Int, minThreshold: Int, unit: String, price: Double, location: String, models: String) -> Unit
) {
    var partNo by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("general") }
    var categoryLabel by remember { mutableStateOf("อะไหล่ทั่วไป") }
    var stockText by remember { mutableStateOf("1") }
    var minThresholdText by remember { mutableStateOf("3") }
    var unit by remember { mutableStateOf("ชิ้น") }
    var priceText by remember { mutableStateOf("") }
    var location by remember { mutableStateOf("ชั้นวาง") }
    var compatibleModels by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("เพิ่มอะไหล่ในคลัง", fontWeight = FontWeight.Bold) },
        text = {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                item {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("ชื่ออะไหล่") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                item {
                    OutlinedTextField(
                        value = partNo,
                        onValueChange = { partNo = it },
                        label = { Text("รหัสพาร์ท (Part No.)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = priceText,
                            onValueChange = { priceText = it },
                            label = { Text("ราคาขาย (บาท)") },
                            modifier = Modifier.weight(1f),
                            singleLine = true
                        )
                        OutlinedTextField(
                            value = unit,
                            onValueChange = { unit = it },
                            label = { Text("หน่วยนับ") },
                            modifier = Modifier.weight(1f),
                            singleLine = true
                        )
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = stockText,
                            onValueChange = { stockText = it },
                            label = { Text("จำนวนเริ่มต้น") },
                            modifier = Modifier.weight(1f),
                            singleLine = true
                        )
                        OutlinedTextField(
                            value = minThresholdText,
                            onValueChange = { minThresholdText = it },
                            label = { Text("จุดเตือนขั้นต่ำ") },
                            modifier = Modifier.weight(1f),
                            singleLine = true
                        )
                    }
                }
                item {
                    OutlinedTextField(
                        value = location,
                        onValueChange = { location = it },
                        label = { Text("ตำแหน่งจัดเก็บ (ชั้นวาง / ลิ้นชัก)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                item {
                    OutlinedTextField(
                        value = compatibleModels,
                        onValueChange = { compatibleModels = it },
                        label = { Text("รุ่นรถที่ใส่ได้ เช่น Wave 110i, Click") },
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (name.isNotBlank()) {
                        val stock = stockText.toIntOrNull() ?: 1
                        val minTh = minThresholdText.toIntOrNull() ?: 3
                        val price = priceText.toDoubleOrNull() ?: 0.0
                        onConfirm(partNo, name, category, categoryLabel, stock, minTh, unit, price, location, compatibleModels)
                    }
                },
                enabled = name.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = RacingRed)
            ) {
                Text("เพิ่มรายการ", color = Color.White)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("ยกเลิก")
            }
        }
    )
}
