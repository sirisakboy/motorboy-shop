package com.example.motorboy

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import com.example.motorboy.theme.MotorBoyTheme
import com.example.motorboy.ui.AppTab
import com.example.motorboy.ui.MotorBoyViewModel
import com.example.motorboy.ui.components.BottomNavigationBar
import com.example.motorboy.ui.components.GarageTopBar
import com.example.motorboy.ui.dialogs.PartInspectorDialog
import com.example.motorboy.ui.dialogs.SettingsDialog
import com.example.motorboy.ui.dialogs.SoundAnalyzerDialog
import com.example.motorboy.ui.screens.*

class MainActivity : ComponentActivity() {

    private val viewModel: MotorBoyViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            val isDarkTheme by viewModel.isDarkTheme.collectAsState()
            val currentTab by viewModel.currentTab.collectAsState()
            val lowStockCount by viewModel.lowStockCount.collectAsState()

            var showSettingsDialog by remember { mutableStateOf(false) }
            var showSoundAnalyzerDialog by remember { mutableStateOf(false) }
            var showPartInspectorDialog by remember { mutableStateOf(false) }

            MotorBoyTheme(darkTheme = isDarkTheme) {
                Scaffold(
                    topBar = {
                        GarageTopBar(
                            isDarkTheme = isDarkTheme,
                            onToggleTheme = { viewModel.toggleTheme() },
                            onOpenSettings = { showSettingsDialog = true },
                            lowStockCount = lowStockCount
                        )
                    },
                    bottomBar = {
                        BottomNavigationBar(
                            currentTab = currentTab,
                            onTabSelected = { viewModel.setTab(it) }
                        )
                    },
                    modifier = Modifier.fillMaxSize()
                ) { innerPadding ->
                    Box(modifier = Modifier.padding(innerPadding)) {
                        when (currentTab) {
                            AppTab.CHAT -> {
                                val messages by viewModel.chatMessages.collectAsState()
                                val isAiLoading by viewModel.isAiLoading.collectAsState()
                                val selectedBike by viewModel.selectedBikeModel.collectAsState()

                                ChatScreen(
                                    messages = messages,
                                    isLoading = isAiLoading,
                                    selectedBikeModel = selectedBike,
                                    onSelectBikeModel = { viewModel.setSelectedBikeModel(it) },
                                    onSendMessage = { viewModel.sendMessage(it) },
                                    onClearChat = { viewModel.clearChat() },
                                    onOpenSoundAnalyzer = { showSoundAnalyzerDialog = true },
                                    onOpenPartInspector = { showPartInspectorDialog = true }
                                )
                            }
                            AppTab.SPECS -> {
                                val subTabIndex by viewModel.specsSubTab.collectAsState()
                                val searchQuery by viewModel.specsSearchQuery.collectAsState()
                                val brandFilter by viewModel.selectedBrandFilter.collectAsState()

                                TorqueAndFICodesScreen(
                                    subTabIndex = subTabIndex,
                                    onSelectSubTab = { viewModel.setSpecsSubTab(it) },
                                    searchQuery = searchQuery,
                                    onSearchQueryChange = { viewModel.setSpecsSearchQuery(it) },
                                    brandFilter = brandFilter,
                                    onBrandFilterChange = { viewModel.setBrandFilter(it) }
                                )
                            }
                            AppTab.KNOWLEDGE -> {
                                val selectedCategory by viewModel.knowledgeCategory.collectAsState()
                                val searchQuery by viewModel.knowledgeSearchQuery.collectAsState()

                                KnowledgeBaseScreen(
                                    selectedCategory = selectedCategory,
                                    onSelectCategory = { viewModel.setKnowledgeCategory(it) },
                                    searchQuery = searchQuery,
                                    onSearchQueryChange = { viewModel.setKnowledgeSearchQuery(it) }
                                )
                            }
                            AppTab.CUSTOMERS -> {
                                val customers by viewModel.customers.collectAsState()
                                val repairRecords by viewModel.repairRecords.collectAsState()
                                val searchQuery by viewModel.customerSearchQuery.collectAsState()

                                CustomerDatabaseScreen(
                                    customers = customers,
                                    repairRecords = repairRecords,
                                    searchQuery = searchQuery,
                                    onSearchQueryChange = { viewModel.setCustomerSearchQuery(it) },
                                    onAddCustomer = { name, phone, bike, plate, note ->
                                        viewModel.addCustomer(name, phone, bike, plate, note)
                                    },
                                    onAddRepairRecord = { customerId, name, bike, plate, desc, parts, partsCost, laborCost ->
                                        viewModel.addRepairRecord(customerId, name, bike, plate, desc, parts, partsCost, laborCost)
                                    }
                                )
                            }
                            AppTab.INVENTORY -> {
                                val inventoryList by viewModel.inventoryList.collectAsState()
                                val searchQuery by viewModel.inventorySearchQuery.collectAsState()
                                val categoryFilter by viewModel.inventoryCategoryFilter.collectAsState()

                                InventoryScreen(
                                    inventoryList = inventoryList,
                                    searchQuery = searchQuery,
                                    onSearchQueryChange = { viewModel.setInventorySearchQuery(it) },
                                    categoryFilter = categoryFilter,
                                    onCategoryFilterChange = { viewModel.setInventoryCategoryFilter(it) },
                                    onUpdateStock = { id, stock -> viewModel.updateStock(id, stock) },
                                    onAddInventoryItem = { partNo, name, cat, catLabel, stock, minTh, unit, price, loc, models ->
                                        viewModel.addInventoryItem(partNo, name, cat, catLabel, stock, minTh, unit, price, loc, models)
                                    },
                                    onDeleteItem = { viewModel.deleteInventoryItem(it) }
                                )
                            }
                            AppTab.INVOICE -> {
                                val customerName by viewModel.invoiceCustomerName.collectAsState()
                                val bikeModel by viewModel.invoiceBikeModel.collectAsState()
                                val licensePlate by viewModel.invoiceLicensePlate.collectAsState()
                                val items by viewModel.invoiceItems.collectAsState()
                                val totalAmount by viewModel.invoiceTotal.collectAsState()

                                QuickInvoiceScreen(
                                    customerName = customerName,
                                    bikeModel = bikeModel,
                                    licensePlate = licensePlate,
                                    onSetCustomerInfo = { name, bike, plate -> viewModel.setInvoiceCustomer(name, bike, plate) },
                                    items = items,
                                    totalAmount = totalAmount,
                                    onAddItem = { name, qty, price, isLabor -> viewModel.addInvoiceItem(name, qty, price, isLabor) },
                                    onRemoveItem = { viewModel.removeInvoiceItem(it) },
                                    onClearInvoice = { viewModel.clearInvoice() }
                                )
                            }
                        }
                    }
                }

                // Global Modals
                if (showSettingsDialog) {
                    val customKey by viewModel.customApiKey.collectAsState()
                    SettingsDialog(
                        customApiKey = customKey,
                        onSaveApiKey = { viewModel.setCustomApiKey(it) },
                        isDarkTheme = isDarkTheme,
                        onToggleTheme = { viewModel.toggleTheme() },
                        onDismiss = { showSettingsDialog = false }
                    )
                }

                if (showSoundAnalyzerDialog) {
                    SoundAnalyzerDialog(
                        onDismiss = { showSoundAnalyzerDialog = false },
                        onSendAnalysisToChat = {
                            viewModel.sendMessage(it)
                            viewModel.setTab(AppTab.CHAT)
                        }
                    )
                }

                if (showPartInspectorDialog) {
                    PartInspectorDialog(
                        onDismiss = { showPartInspectorDialog = false },
                        onSendAnalysisToChat = {
                            viewModel.sendMessage(it)
                            viewModel.setTab(AppTab.CHAT)
                        }
                    )
                }
            }
        }
    }
}
