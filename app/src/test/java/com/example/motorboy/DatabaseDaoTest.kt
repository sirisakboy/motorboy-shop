package com.example.motorboy

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.motorboy.data.local.CustomerDao
import com.example.motorboy.data.local.InventoryDao
import com.example.motorboy.data.local.MotorBoyDatabase
import com.example.motorboy.data.local.RepairRecordDao
import com.example.motorboy.data.model.CustomerEntity
import com.example.motorboy.data.model.InventoryEntity
import com.example.motorboy.data.model.RepairRecordEntity
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DatabaseDaoTest {

    private lateinit var database: MotorBoyDatabase
    private lateinit var customerDao: CustomerDao
    private lateinit var repairRecordDao: RepairRecordDao
    private lateinit var inventoryDao: InventoryDao

    @Before
    fun setup() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        database = Room.inMemoryDatabaseBuilder(context, MotorBoyDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        customerDao = database.customerDao()
        repairRecordDao = database.repairRecordDao()
        inventoryDao = database.inventoryDao()
    }

    @After
    fun tearDown() {
        database.close()
    }

    @Test
    fun testCustomerInsertAndQuery() = runBlocking {
        val customer = CustomerEntity(
            id = 101,
            name = "กิตติศักดิ์ ช่างเครื่อง",
            phone = "089-999-8888",
            bikeModel = "Yamaha Grand Filano 125",
            licensePlate = "2กข 9999",
            note = "เช็คระยะ 10,000 กม."
        )

        customerDao.insertCustomer(customer)

        val retrieved = customerDao.getCustomerById(101)
        assertNotNull(retrieved)
        assertEquals("กิตติศักดิ์ ช่างเครื่อง", retrieved?.name)
        assertEquals("Yamaha Grand Filano 125", retrieved?.bikeModel)

        val searchResults = customerDao.searchCustomers("Grand Filano").first()
        assertEquals(1, searchResults.size)
        assertEquals(101L, searchResults[0].id)
    }

    @Test
    fun testInventoryInsertAndStockUpdate() = runBlocking {
        val item = InventoryEntity(
            id = 201,
            partNo = "BELT-YAM-01",
            name = "สายพานขับ Grand Filano",
            category = "belt",
            categoryLabel = "ระบบส่งกำลัง",
            stock = 10,
            minThreshold = 3,
            price = 380.0,
            costPrice = 260.0
        )

        inventoryDao.insertItem(item)

        var allItems = inventoryDao.getAllInventory().first()
        assertEquals(1, allItems.size)
        assertEquals(10, allItems[0].stock)

        // Decrement stock to 2 (below threshold 3)
        inventoryDao.updateStock(201, 2)

        val lowStockItems = inventoryDao.getLowStockItems().first()
        assertEquals(1, lowStockItems.size)
        assertEquals(201L, lowStockItems[0].id)
        assertEquals(2, lowStockItems[0].stock)
    }

    @Test
    fun testRepairRecordCreationAndCustomerHistory() = runBlocking {
        val record1 = RepairRecordEntity(
            id = 301,
            customerId = 50,
            customerName = "น้าเสือ บางปะกง",
            bikeModel = "Honda Click 160",
            licensePlate = "3ขค 4567",
            description = "ล้างชุดข้าง เปลี่ยนเม็ดตุ้มถ่วง",
            partsUsed = "เม็ดตุ้มถ่วง 6 เม็ด",
            partsCost = 280.0,
            laborCost = 150.0,
            totalCost = 430.0,
            status = "เสร็จสิ้น"
        )

        val record2 = RepairRecordEntity(
            id = 302,
            customerId = 50,
            customerName = "น้าเสือ บางปะกง",
            bikeModel = "Honda Click 160",
            licensePlate = "3ขค 4567",
            description = "เปลี่ยนผ้าเบรกหน้า-หลัง",
            partsUsed = "ผ้าเบรกดิสก์หน้า, ผ้าเบรกดรัมหลัง",
            partsCost = 350.0,
            laborCost = 100.0,
            totalCost = 450.0,
            status = "เสร็จสิ้น"
        )

        repairRecordDao.insertRecord(record1)
        repairRecordDao.insertRecord(record2)

        val customerHistory = repairRecordDao.getRecordsByCustomerId(50).first()
        assertEquals(2, customerHistory.size)
        val totalRevenue = customerHistory.sumOf { it.totalCost }
        assertEquals(880.0, totalRevenue, 0.001)
    }
}
