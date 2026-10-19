package com.example.motorboy.data.repository

import com.example.motorboy.data.local.CustomerDao
import com.example.motorboy.data.local.InventoryDao
import com.example.motorboy.data.local.PrepopulatedData
import com.example.motorboy.data.local.RepairRecordDao
import com.example.motorboy.data.model.*
import com.example.motorboy.data.remote.GeminiService
import kotlinx.coroutines.flow.Flow

class MotorBoyRepository(
    private val customerDao: CustomerDao,
    private val repairRecordDao: RepairRecordDao,
    private val inventoryDao: InventoryDao,
    private val geminiService: GeminiService
) {
    // Customers
    val allCustomers: Flow<List<CustomerEntity>> = customerDao.getAllCustomers()

    fun searchCustomers(query: String): Flow<List<CustomerEntity>> =
        customerDao.searchCustomers(query)

    suspend fun insertCustomer(customer: CustomerEntity): Long =
        customerDao.insertCustomer(customer)

    suspend fun updateCustomer(customer: CustomerEntity) =
        customerDao.updateCustomer(customer)

    suspend fun deleteCustomer(customer: CustomerEntity) =
        customerDao.deleteCustomer(customer)

    // Repair Records
    val allRepairRecords: Flow<List<RepairRecordEntity>> = repairRecordDao.getAllRecords()

    fun getRecordsByCustomerId(customerId: Long): Flow<List<RepairRecordEntity>> =
        repairRecordDao.getRecordsByCustomerId(customerId)

    suspend fun insertRepairRecord(record: RepairRecordEntity): Long =
        repairRecordDao.insertRecord(record)

    suspend fun updateRepairRecord(record: RepairRecordEntity) =
        repairRecordDao.updateRecord(record)

    suspend fun deleteRepairRecord(record: RepairRecordEntity) =
        repairRecordDao.deleteRecord(record)

    // Inventory
    val allInventory: Flow<List<InventoryEntity>> = inventoryDao.getAllInventory()
    val lowStockInventory: Flow<List<InventoryEntity>> = inventoryDao.getLowStockItems()

    fun searchInventory(query: String): Flow<List<InventoryEntity>> =
        inventoryDao.searchInventory(query)

    suspend fun insertInventoryItem(item: InventoryEntity): Long =
        inventoryDao.insertItem(item)

    suspend fun updateInventoryItem(item: InventoryEntity) =
        inventoryDao.updateItem(item)

    suspend fun updateStock(id: Long, newStock: Int) =
        inventoryDao.updateStock(id, newStock)

    suspend fun deleteInventoryItem(item: InventoryEntity) =
        inventoryDao.deleteItem(item)

    // Static Prepopulated Specs
    fun getFiCodes(): List<FICode> = PrepopulatedData.FI_CODES
    fun getTorqueSpecs(): List<TorqueSpec> = PrepopulatedData.TORQUE_SPECS
    fun getValveSpecs(): List<ValveSpec> = PrepopulatedData.VALVE_SPECS
    fun getSparkPlugSpecs(): List<SparkPlugSpec> = PrepopulatedData.SPARK_PLUG_SPECS
    fun getKnowledgeArticles(): List<KnowledgeArticle> = PrepopulatedData.KNOWLEDGE_ARTICLES

    // AI Diagnostics
    suspend fun askNongSingAI(prompt: String, bikeModel: String, customApiKey: String?): String {
        return geminiService.analyzeMotorcycleIssue(prompt, bikeModel, customApiKey)
    }
}
