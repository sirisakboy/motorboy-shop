package com.example.motorboy.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import com.example.motorboy.data.local.PrepopulatedData
import com.example.motorboy.data.model.KnowledgeArticle
import com.example.motorboy.theme.*

@Composable
fun KnowledgeBaseScreen(
    selectedCategory: String,
    onSelectCategory: (String) -> Unit,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val categories = listOf(
        Pair("all", "ทั้งหมด"),
        Pair("electrical", "⚡ ระบบไฟ & ชาร์จ"),
        Pair("cvt", "⚙️ สายพาน CVT"),
        Pair("fuel", "⛽ ปั๊มติ๊ก & หัวฉีด"),
        Pair("cooling", "🌡️ หม้อน้ำ Overheat")
    )

    val articles = remember(selectedCategory, searchQuery) {
        PrepopulatedData.KNOWLEDGE_ARTICLES.filter { art ->
            val matchesCat = selectedCategory == "all" || art.category == selectedCategory
            val matchesQuery = searchQuery.isBlank() ||
                    art.title.contains(searchQuery, ignoreCase = true) ||
                    art.summary.contains(searchQuery, ignoreCase = true)
            matchesCat && matchesQuery
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        // Search & Category Chips
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = { Text("ค้นหาคู่มือช่าง เช่น ไฟชาร์จ, ปั๊มติ๊ก, ออกตัวสั่น...", fontSize = 13.sp) },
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
                        .testTag("knowledge_search_input")
                )

                Spacer(modifier = Modifier.height(8.dp))
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    items(categories) { (id, label) ->
                        val isSelected = selectedCategory == id
                        FilterChip(
                            selected = isSelected,
                            onClick = { onSelectCategory(id) },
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

        // Articles List
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            items(articles) { article ->
                KnowledgeArticleCard(article)
            }
        }
    }
}

@Composable
fun KnowledgeArticleCard(article: KnowledgeArticle) {
    var expanded by remember { mutableStateOf(false) }

    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { expanded = !expanded }
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant)
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = article.categoryLabel,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = NeonYellow
                    )
                }

                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(RacingRed.copy(alpha = 0.15f))
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = article.difficulty,
                        fontSize = 10.sp,
                        color = RacingRed,
                        fontWeight = FontWeight.Bold
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = article.title,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface
            )

            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = article.summary,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            AnimatedVisibility(visible = expanded) {
                Column(modifier = Modifier.padding(top = 10.dp)) {
                    Divider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.3f))
                    Spacer(modifier = Modifier.height(10.dp))

                    if (article.symptoms.isNotEmpty()) {
                        Text("⚠️ อาการที่พบ:", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = RacingRed)
                        article.symptoms.forEach { s ->
                            Text("• $s", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 6.dp, top = 2.dp))
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                    }

                    if (article.toolsNeeded.isNotEmpty()) {
                        Text("🛠️ เครื่องมือที่จำเป็น:", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = ElectricBlue)
                        article.toolsNeeded.forEach { t ->
                            Text("• $t", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 6.dp, top = 2.dp))
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                    }

                    Text("📋 ขั้นตอนการตรวจซ่อม (Step-by-Step):", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
                    article.steps.forEach { step ->
                        Text(step, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.padding(vertical = 3.dp))
                    }

                    if (article.proTips.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(NeonYellow.copy(alpha = 0.12f))
                                .padding(8.dp)
                        ) {
                            Column {
                                Text("💡 เคล็ดลับช่างบอย หนองตาไก้:", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = NeonYellow)
                                article.proTips.forEach { tip ->
                                    Text("• $tip", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurface)
                                }
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(6.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (expanded) "ย่อเนื้อหา ▲" else "อ่านขั้นตอนซ่อมละเอียด ▼",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = RacingRed
                )
            }
        }
    }
}
