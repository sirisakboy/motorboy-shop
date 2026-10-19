package com.example.motorboy.data.local

import androidx.room.*
import com.example.motorboy.data.model.CustomerEntity
import com.example.motorboy.data.model.RepairRecordEntity
import com.example.motorboy.data.model.InventoryEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface CustomerDao {
    @Query("SELECT * FROM customers ORDER BY id DESC")
    fun getAllCustomers(): Flow<List<CustomerEntity>>

    @Query("SELECT * FROM customers WHERE id = :id")
    suspend fun getCustomerById(id: Long): CustomerEntity?

    @Query("SELECT * FROM customers WHERE name LIKE '%' || :query || '%' OR licensePlate LIKE '%' || :query || '%' OR phone LIKE '%' || :query || '%' OR bikeModel LIKE '%' || :query || '%'")
    fun searchCustomers(query: String): Flow<List<CustomerEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertCustomer(customer: CustomerEntity): Long

    @Update
    suspend fun updateCustomer(customer: CustomerEntity)

    @Delete
    suspend fun deleteCustomer(customer: CustomerEntity)
}

@Dao
interface RepairRecordDao {
    @Query("SELECT * FROM repair_records ORDER BY date DESC")
    fun getAllRecords(): Flow<List<RepairRecordEntity>>

    @Query("SELECT * FROM repair_records WHERE customerId = :customerId ORDER BY date DESC")
    fun getRecordsByCustomerId(customerId: Long): Flow<List<RepairRecordEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertRecord(record: RepairRecordEntity): Long

    @Update
    suspend fun updateRecord(record: RepairRecordEntity)

    @Delete
    suspend fun deleteRecord(record: RepairRecordEntity)
}

@Dao
interface InventoryDao {
    @Query("SELECT * FROM inventory ORDER BY name ASC")
    fun getAllInventory(): Flow<List<InventoryEntity>>

    @Query("SELECT * FROM inventory WHERE stock <= minThreshold")
    fun getLowStockItems(): Flow<List<InventoryEntity>>

    @Query("SELECT * FROM inventory WHERE name LIKE '%' || :query || '%' OR partNo LIKE '%' || :query || '%' OR compatibleModels LIKE '%' || :query || '%'")
    fun searchInventory(query: String): Flow<List<InventoryEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertItem(item: InventoryEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(items: List<InventoryEntity>)

    @Update
    suspend fun updateItem(item: InventoryEntity)

    @Delete
    suspend fun deleteItem(item: InventoryEntity)

    @Query("UPDATE inventory SET stock = :newStock, lastUpdated = :timestamp WHERE id = :id")
    suspend fun updateStock(id: Long, newStock: Int, timestamp: Long = System.currentTimeMillis())

    @Query("SELECT COUNT(*) FROM inventory")
    suspend fun getCount(): Int
}
