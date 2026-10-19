package com.example.motorboy.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.motorboy.BuildConfig
import com.example.motorboy.data.local.MotorBoyDatabase
import com.example.motorboy.data.local.PrepopulatedData
import com.example.motorboy.data.model.*
import com.example.motorboy.data.remote.GeminiService
import com.example.motorboy.data.repository.MotorBoyRepository
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.*

enum class AppTab(val title: String, val iconName: String) {
    CHAT("น้องซิ่ง AI", "chat"),
    SPECS("สเปก & FI โค้ด", "wrench"),
    KNOWLEDGE("คู่มือช่าง", "book"),
    CUSTOMERS("ลูกค้า & ประวัติ", "users"),
    INVENTORY("คลังอะไหล่", "box"),
    INVOICE("ออกบิล / ใบเสร็จ", "receipt")
}

@OptIn(ExperimentalCoroutinesApi::class)
class MotorBoyViewModel(application: Application) : AndroidViewModel(application) {

    private val repository: MotorBoyRepository

    init {
        val db = MotorBoyDatabase.getDatabase(application, viewModelScope)
        val geminiService = GeminiService(BuildConfig.GEMINI_API_KEY)
        repository = MotorBoyRepository(
            customerDao = db.customerDao(),
            repairRecordDao = db.repairRecordDao(),
            inventoryDao = db.inventoryDao(),
            geminiService = geminiService
        )
    }

    // App Navigation & Settings State
    private val _currentTab = MutableStateFlow(AppTab.CHAT)
    val currentTab: StateFlow<AppTab> = _currentTab.asStateFlow()

    private val _isDarkTheme = MutableStateFlow(true)
    val isDarkTheme: StateFlow<Boolean> = _isDarkTheme.asStateFlow()

    private val _customApiKey = MutableStateFlow("")
    val customApiKey: StateFlow<String> = _customApiKey.asStateFlow()

    private val _selectedBikeModel = MutableStateFlow("Honda Wave 110i")
    val selectedBikeModel: StateFlow<String> = _selectedBikeModel.asStateFlow()

    // Chat State
    private val _chatMessages = MutableStateFlow<List<ChatMessage>>(
        listOf(
            ChatMessage(
                role = "assistant",
                content = """
                    สวัสดีจิ๊กโก๋ทุกท่าน~ 💋 หนู **"น้องซิ่ง"** ช่างสาวซิ่งประจำร้าน **บอย อะไหล่ยนต์ (ช่างบอย หนองตาไก้)** เองจ้า! 🏍️💨
                    
                    มีปัญหาเรื่องรถจักรยานยนต์ รถแข่ง มอไซค์แม่บ้าน คาบูเรเตอร์ ระบบหัวฉีด PGM-FI หรือ **จักรยานยนต์ไฟฟ้า (EV / E-Bike)** สตาร์ทไม่ติด ไฟเครื่องกระพริบโชว์ วิ่งแล้วสะดุด หรืออยากเช็คค่าแรงขันน็อต พิมพ์ถามหนูได้เลยนะจ๊ะ! ⚙️
                """.trimIndent(),
                timestamp = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())
            )
        )
    )
    val chatMessages: StateFlow<List<ChatMessage>> = _chatMessages.asStateFlow()

    private val _isAiLoading = MutableStateFlow(false)
    val isAiLoading: StateFlow<Boolean> = _isAiLoading.asStateFlow()

    // Specs & Codes State
    private val _specsSearchQuery = MutableStateFlow("")
    val specsSearchQuery: StateFlow<String> = _specsSearchQuery.asStateFlow()

    private val _selectedBrandFilter = MutableStateFlow("ทั้งหมด")
    val selectedBrandFilter: StateFlow<String> = _selectedBrandFilter.asStateFlow()

    private val _specsSubTab = MutableStateFlow(0) // 0: FI Codes, 1: Torque, 2: Valve, 3: Spark Plug
    val specsSubTab: StateFlow<Int> = _specsSubTab.asStateFlow()

    // Knowledge Base State
    private val _knowledgeCategory = MutableStateFlow("all")
    val knowledgeCategory: StateFlow<String> = _knowledgeCategory.asStateFlow()

    private val _knowledgeSearchQuery = MutableStateFlow("")
    val knowledgeSearchQuery: StateFlow<String> = _knowledgeSearchQuery.asStateFlow()

    // Customer & Repair State
    private val _customerSearchQuery = MutableStateFlow("")
    val customerSearchQuery: StateFlow<String> = _customerSearchQuery.asStateFlow()

    val customers: StateFlow<List<CustomerEntity>> = _customerSearchQuery
        .flatMapLatest { query ->
            if (query.isBlank()) repository.allCustomers
            else repository.searchCustomers(query)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val repairRecords: StateFlow<List<RepairRecordEntity>> = repository.allRepairRecords
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    // Inventory State
    private val _inventorySearchQuery = MutableStateFlow("")
    val inventorySearchQuery: StateFlow<String> = _inventorySearchQuery.asStateFlow()

    private val _inventoryCategoryFilter = MutableStateFlow("all")
    val inventoryCategoryFilter: StateFlow<String> = _inventoryCategoryFilter.asStateFlow()

    val inventoryList: StateFlow<List<InventoryEntity>> = combine(
        _inventorySearchQuery,
        _inventoryCategoryFilter,
        repository.allInventory
    ) { query, cat, list ->
        list.filter { item ->
            val matchesQuery = query.isBlank() || 
                item.name.contains(query, ignoreCase = true) || 
                item.partNo.contains(query, ignoreCase = true) ||
                item.compatibleModels.contains(query, ignoreCase = true)
            val matchesCat = cat == "all" || item.category == cat
            matchesQuery && matchesCat
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val lowStockCount: StateFlow<Int> = repository.lowStockInventory
        .map { it.size }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0)

    // Invoice Generator State
    private val _invoiceCustomerName = MutableStateFlow("")
    val invoiceCustomerName: StateFlow<String> = _invoiceCustomerName.asStateFlow()

    private val _invoiceBikeModel = MutableStateFlow("")
    val invoiceBikeModel: StateFlow<String> = _invoiceBikeModel.asStateFlow()

    private val _invoiceLicensePlate = MutableStateFlow("")
    val invoiceLicensePlate: StateFlow<String> = _invoiceLicensePlate.asStateFlow()

    private val _invoiceItems = MutableStateFlow<List<InvoiceItem>>(
        listOf(
            InvoiceItem(name = "น้ำมันเครื่องสังเคราะห์ 4T (0.8L)", quantity = 1, unitPrice = 160.0),
            InvoiceItem(name = "ค่าแรงตรวจเช็คระบบ & เปลี่ยนถ่าย", quantity = 1, unitPrice = 80.0, isLabor = true)
        )
    )
    val invoiceItems: StateFlow<List<InvoiceItem>> = _invoiceItems.asStateFlow()

    val invoiceTotal: StateFlow<Double> = _invoiceItems.map { items ->
        items.sumOf { it.total }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 240.0)

    // Public setters & operations
    fun setTab(tab: AppTab) {
        _currentTab.value = tab
    }

    fun toggleTheme() {
        _isDarkTheme.value = !_isDarkTheme.value
    }

    fun setCustomApiKey(key: String) {
        _customApiKey.value = key
    }

    fun setSelectedBikeModel(model: String) {
        _selectedBikeModel.value = model
    }

    fun setSpecsSearchQuery(query: String) {
        _specsSearchQuery.value = query
    }

    fun setBrandFilter(brand: String) {
        _selectedBrandFilter.value = brand
    }

    fun setSpecsSubTab(index: Int) {
        _specsSubTab.value = index
    }

    fun setKnowledgeCategory(cat: String) {
        _knowledgeCategory.value = cat
    }

    fun setKnowledgeSearchQuery(query: String) {
        _knowledgeSearchQuery.value = query
    }

    fun setCustomerSearchQuery(query: String) {
        _customerSearchQuery.value = query
    }

    fun setInventorySearchQuery(query: String) {
        _inventorySearchQuery.value = query
    }

    fun setInventoryCategoryFilter(cat: String) {
        _inventoryCategoryFilter.value = cat
    }

    // Chat Action
    fun sendMessage(text: String) {
        if (text.isBlank()) return

        val userMsg = ChatMessage(
            role = "user",
            content = text.trim(),
            timestamp = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())
        )
        _chatMessages.value = _chatMessages.value + userMsg
        _isAiLoading.value = true

        viewModelScope.launch {
            val responseText = repository.askNongSingAI(
                prompt = text,
                bikeModel = _selectedBikeModel.value,
                customApiKey = _customApiKey.value.takeIf { it.isNotBlank() }
            )

            val aiMsg = ChatMessage(
                role = "assistant",
                content = responseText,
                timestamp = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date()),
                isDiagnostic = true
            )
            _chatMessages.value = _chatMessages.value + aiMsg
            _isAiLoading.value = false
        }
    }

    fun clearChat() {
        _chatMessages.value = listOf(
            ChatMessage(
                role = "assistant",
                content = "ยินดีต้อนรับกลับมาจ้า! ช่างบอย และน้องซิ่ง พร้อมช่วยวิเคราะห์อาการและสเปกรถมอเตอร์ไซค์เสมอ พิมพ์ถามได้เลยนะจ๊ะ 🏍️💨",
                timestamp = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())
            )
        )
    }

    // Customer & Repair Operations
    fun addCustomer(name: String, phone: String, bikeModel: String, licensePlate: String, note: String) {
        viewModelScope.launch {
            repository.insertCustomer(
                CustomerEntity(
                    name = name,
                    phone = phone,
                    bikeModel = bikeModel,
                    licensePlate = licensePlate,
                    note = note
                )
            )
        }
    }

    fun addRepairRecord(customerId: Long, name: String, bikeModel: String, licensePlate: String, description: String, partsUsed: String, partsCost: Double, laborCost: Double) {
        viewModelScope.launch {
            repository.insertRepairRecord(
                RepairRecordEntity(
                    customerId = customerId,
                    customerName = name,
                    bikeModel = bikeModel,
                    licensePlate = licensePlate,
                    description = description,
                    partsUsed = partsUsed,
                    partsCost = partsCost,
                    laborCost = laborCost,
                    totalCost = partsCost + laborCost,
                    status = "เสร็จสิ้น"
                )
            )
        }
    }

    // Inventory Operations
    fun updateStock(id: Long, newStock: Int) {
        viewModelScope.launch {
            repository.updateStock(id, newStock.coerceAtLeast(0))
        }
    }

    fun addInventoryItem(partNo: String, name: String, category: String, categoryLabel: String, stock: Int, minThreshold: Int, unit: String, price: Double, location: String, models: String) {
        viewModelScope.launch {
            repository.insertInventoryItem(
                InventoryEntity(
                    partNo = partNo,
                    name = name,
                    category = category,
                    categoryLabel = categoryLabel,
                    stock = stock,
                    minThreshold = minThreshold,
                    unit = unit,
                    price = price,
                    location = location,
                    compatibleModels = models
                )
            )
        }
    }

    fun deleteInventoryItem(item: InventoryEntity) {
        viewModelScope.launch {
            repository.deleteInventoryItem(item)
        }
    }

    // Invoice Operations
    fun setInvoiceCustomer(name: String, bikeModel: String, plate: String) {
        _invoiceCustomerName.value = name
        _invoiceBikeModel.value = bikeModel
        _invoiceLicensePlate.value = plate
    }

    fun addInvoiceItem(name: String, quantity: Int, unitPrice: Double, isLabor: Boolean) {
        _invoiceItems.value = _invoiceItems.value + InvoiceItem(
            name = name,
            quantity = quantity,
            unitPrice = unitPrice,
            isLabor = isLabor
        )
    }

    fun removeInvoiceItem(id: String) {
        _invoiceItems.value = _invoiceItems.value.filter { it.id != id }
    }

    fun clearInvoice() {
        _invoiceItems.value = emptyList()
    }
}
