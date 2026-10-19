package com.example.motorboy.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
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
import com.example.motorboy.data.local.PrepopulatedData
import com.example.motorboy.data.model.FICode
import com.example.motorboy.data.model.SparkPlugSpec
import com.example.motorboy.data.model.TorqueSpec
import com.example.motorboy.data.model.ValveSpec
import com.example.motorboy.theme.*

@Composable
fun TorqueAndFICodesScreen(
    subTabIndex: Int,
    onSelectSubTab: (Int) -> Unit,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    brandFilter: String,
    onBrandFilterChange: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val subTabs = listOf("⚡ ถอดรหัส FI โค้ด", "⚙️ ค่าแรงขัน (Torque)", "🔧 ระยะตั้งวาล์ว", "🔥 สภาพสีหัวเทียน")
    val brands = listOf("ทั้งหมด", "Honda", "Yamaha")

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        // Tab Selector
        TabRow(
            selectedTabIndex = subTabIndex,
            containerColor = MaterialTheme.colorScheme.surface,
            contentColor = RacingRed,
            modifier = Modifier.fillMaxWidth()
        ) {
            subTabs.forEachIndexed { index, title ->
                Tab(
                    selected = subTabIndex == index,
                    onClick = { onSelectSubTab(index) },
                    text = {
                        Text(
                            text = title,
                            fontSize = 11.sp,
                            fontWeight = if (subTabIndex == index) FontWeight.Bold else FontWeight.Normal,
                            maxLines = 1
                        )
                    }
                )
            }
        }

        // Search and Filter Bar
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = { Text("ค้นหารุ่นรถ, รหัสโค้ด, ชิ้นส่วน...", fontSize = 13.sp) },
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Default.Search,
                            contentDescription = "Search",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                        )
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
                        .testTag("specs_search_input")
                )

                if (subTabIndex != 3) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "ค่ายรถ:",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        brands.forEach { b ->
                            val isSel = brandFilter == b
                            FilterChip(
                                selected = isSel,
                                onClick = { onBrandFilterChange(b) },
                                label = { Text(b, fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = RacingRed,
                                    selectedLabelColor = Color.White
                                )
                            )
                        }
                    }
                }
            }
        }

        // Content Area by Selected SubTab
        when (subTabIndex) {
            0 -> FICodesList(searchQuery, brandFilter)
            1 -> TorqueSpecsList(searchQuery, brandFilter)
            2 -> ValveSpecsList(searchQuery, brandFilter)
            3 -> SparkPlugSpecsList(searchQuery)
        }
    }
}

@Composable
fun FICodesList(searchQuery: String, brandFilter: String) {
    val items = remember(searchQuery, brandFilter) {
        PrepopulatedData.FI_CODES.filter { fi ->
            val matchesBrand = brandFilter == "ทั้งหมด" || fi.brand.equals(brandFilter, ignoreCase = true)
            val matchesQuery = searchQuery.isBlank() ||
                    fi.code.toString() == searchQuery.trim() ||
                    fi.sensor.contains(searchQuery, ignoreCase = true) ||
                    fi.symptom.contains(searchQuery, ignoreCase = true)
            matchesBrand && matchesQuery
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                shape = RoundedCornerShape(12.dp)
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("💡", fontSize = 24.sp)
                    Spacer(modifier = Modifier.width(10.dp))
                    Text(
                        text = "วิธีอ่านไฟกระพริบ: ไฟติดยาว 1.3 วิ = นับ 10, ไฟกระพริบสั้น 0.5 วิ = นับ 1 (เช่น ยาว 1 + สั้น 2 = โค้ด 12)",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        items(items) { fi ->
            FICodeCard(fi)
        }
    }
}

@Composable
fun FICodeCard(fi: FICode) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(RacingRed),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = fi.code.toString(),
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Black,
                            color = Color.White
                        )
                    }
                    Column {
                        Text(
                            text = "โค้ดกระพริบ ${fi.code} (${fi.brand})",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            text = fi.sensor,
                            fontSize = 12.sp,
                            color = NeonYellow,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = "⚠️ อาการ: ${fi.symptom}",
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurface
            )

            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "🔍 จุดตรวจเช็ค:",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            fi.checkPoints.forEach { pt ->
                Text(
                    text = "• $pt",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 6.dp, top = 2.dp)
                )
            }

            Spacer(modifier = Modifier.height(6.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(NeonGreen.copy(alpha = 0.1f))
                    .padding(8.dp)
            ) {
                Text(
                    text = "🔧 วิธีแก้: ${fi.solution}",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = NeonGreen
                )
            }
        }
    }
}

@Composable
fun TorqueSpecsList(searchQuery: String, brandFilter: String) {
    val items = remember(searchQuery, brandFilter) {
        PrepopulatedData.TORQUE_SPECS.filter { t ->
            val matchesBrand = brandFilter == "ทั้งหมด" || t.brand.equals(brandFilter, ignoreCase = true)
            val matchesQuery = searchQuery.isBlank() ||
                    t.model.contains(searchQuery, ignoreCase = true) ||
                    t.partName.contains(searchQuery, ignoreCase = true) ||
                    t.category.contains(searchQuery, ignoreCase = true)
            matchesBrand && matchesQuery
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items(items) { torque ->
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
                        Text(
                            text = torque.model,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = RacingRed
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(MaterialTheme.colorScheme.surfaceVariant)
                                .padding(horizontal = 6.dp, vertical = 2.dp)
                        ) {
                            Text(torque.category, fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }

                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = torque.partName,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )

                    Spacer(modifier = Modifier.height(8.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = RacingRed.copy(alpha = 0.12f),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                Text("แรงขันปอนด์ (Nm)", fontSize = 10.sp, color = RacingRed)
                                Text(torque.torqueNm, fontSize = 16.sp, fontWeight = FontWeight.Black, color = RacingRed)
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = NeonYellow.copy(alpha = 0.12f),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                Text("แรงขัน (kgf.m)", fontSize = 10.sp, color = NeonYellow)
                                Text(torque.torqueKgf, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = NeonYellow)
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            modifier = Modifier.weight(0.8f)
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                Text("ขนาดเกลียว", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(torque.boltSize, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
                            }
                        }
                    }

                    if (torque.note.isNotBlank()) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "💡 ข้อควรระวัง: ${torque.note}",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun ValveSpecsList(searchQuery: String, brandFilter: String) {
    val items = remember(searchQuery, brandFilter) {
        PrepopulatedData.VALVE_SPECS.filter { v ->
            val matchesBrand = brandFilter == "ทั้งหมด" || v.brand.equals(brandFilter, ignoreCase = true)
            val matchesQuery = searchQuery.isBlank() ||
                    v.model.contains(searchQuery, ignoreCase = true)
            matchesBrand && matchesQuery
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items(items) { valve ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = valve.model,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )

                    Spacer(modifier = Modifier.height(8.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = ElectricBlue.copy(alpha = 0.12f),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                Text("วาล์วไอดี (Intake)", fontSize = 11.sp, color = ElectricBlue)
                                Text(valve.intakeMm, fontSize = 15.sp, fontWeight = FontWeight.Black, color = ElectricBlue)
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = RacingRed.copy(alpha = 0.12f),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                Text("วาล์วไอเสีย (Exhaust)", fontSize = 11.sp, color = RacingRed)
                                Text(valve.exhaustMm, fontSize = 15.sp, fontWeight = FontWeight.Black, color = RacingRed)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "• ระยะห่างเขี้ยวหัวเทียน: ${valve.sparkPlugGap}",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (valve.notes.isNotBlank()) {
                        Text(
                            text = "• ข้อแนะนำ: ${valve.notes}",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SparkPlugSpecsList(searchQuery: String) {
    val items = remember(searchQuery) {
        PrepopulatedData.SPARK_PLUG_SPECS.filter { sp ->
            searchQuery.isBlank() ||
                    sp.condition.contains(searchQuery, ignoreCase = true) ||
                    sp.colorName.contains(searchQuery, ignoreCase = true) ||
                    sp.symptom.contains(searchQuery, ignoreCase = true)
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items(items) { plug ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .clip(CircleShape)
                                .background(
                                    try {
                                        Color(android.graphics.Color.parseColor(plug.colorHex))
                                    } catch (e: Exception) {
                                        RacingRed
                                    }
                                )
                        )
                        Column {
                            Text(
                                text = plug.condition,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                            Text(
                                text = plug.colorName,
                                fontSize = 12.sp,
                                color = NeonYellow
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "⚠️ อาการ: ${plug.symptom}",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurface
                    )

                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "🔍 สาเหตุที่เป็นไปได้:",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    plug.causes.forEach { cause ->
                        Text(
                            text = "• $cause",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 6.dp, top = 2.dp)
                        )
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(NeonGreen.copy(alpha = 0.1f))
                            .padding(8.dp)
                    ) {
                        Text(
                            text = "🔧 วิธีแก้ไข: ${plug.solution}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = NeonGreen
                        )
                    }
                }
            }
        }
    }
}
