package com.example.motorboy.ui.components

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.motorboy.theme.RacingRed
import com.example.motorboy.ui.AppTab

@Composable
fun BottomNavigationBar(
    currentTab: AppTab,
    onTabSelected: (AppTab) -> Unit,
    modifier: Modifier = Modifier
) {
    NavigationBar(
        tonalElevation = 8.dp,
        containerColor = MaterialTheme.colorScheme.surface,
        modifier = modifier.testTag("bottom_nav_bar")
    ) {
        val tabs = listOf(
            Triple(AppTab.CHAT, Icons.Default.SmartToy, "น้องซิ่ง AI"),
            Triple(AppTab.SPECS, Icons.Default.Speed, "สเปก/FI"),
            Triple(AppTab.KNOWLEDGE, Icons.Default.MenuBook, "คู่มือช่าง"),
            Triple(AppTab.CUSTOMERS, Icons.Default.People, "ลูกค้า"),
            Triple(AppTab.INVENTORY, Icons.Default.Inventory2, "อะไหล่"),
            Triple(AppTab.INVOICE, Icons.Default.ReceiptLong, "บิล/เสร็จ")
        )

        tabs.forEach { (tab, icon, label) ->
            val selected = currentTab == tab
            NavigationBarItem(
                selected = selected,
                onClick = { onTabSelected(tab) },
                icon = {
                    Icon(
                        imageVector = icon,
                        contentDescription = label
                    )
                },
                label = {
                    Text(
                        text = label,
                        fontSize = 10.sp,
                        maxLines = 1
                    )
                },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = RacingRed,
                    selectedTextColor = RacingRed,
                    indicatorColor = RacingRed.copy(alpha = 0.15f),
                    unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant
                ),
                modifier = Modifier.testTag("nav_tab_${tab.name.lowercase()}")
            )
        }
    }
}
