package com.example.motorboy

import com.example.motorboy.data.model.CustomerEntity
import com.example.motorboy.data.model.InventoryEntity
import com.example.motorboy.data.model.RepairRecordEntity
import org.junit.Assert.*
import org.junit.Test

class ModelsTest {

    @Test
    fun testCustomerEntityCreation() {
        val customer = CustomerEntity(
            id = 1,
            name = "สมชาย ใจดี",
            phone = "081-234-5678",
            bikeModel = "Honda Wave 110i",
            licensePlate = "1กข 1234 กทม",
            note = "ลูกค้าประจำ"
        )

        assertEquals(1L, customer.id)
        assertEquals("สมชาย ใจดี", customer.name)
        assertEquals("081-234-5678", customer.phone)
        assertEquals("Honda Wave 110i", customer.bikeModel)
        assertEquals("1กข 1234 กทม", customer.licensePlate)
        assertEquals("ลูกค้าประจำ", customer.note)
    }

    @Test
    fun testRepairRecordCostCalculation() {
        val partsCost = 450.0
        val laborCost = 150.0
        val totalCost = partsCost + laborCost

        val record = RepairRecordEntity(
            id = 10,
            customerId = 1,
            customerName = "สมชาย ใจดี",
            bikeModel = "Honda Wave 110i",
            licensePlate = "1กข 1234",
            description = "เปลี่ยนถ่ายน้ำมันเครื่อง และ หัวเทียน",
            partsUsed = "น้ำมันเครื่อง Castrol, หัวเทียน NGK",
            partsCost = partsCost,
            laborCost = laborCost,
            totalCost = totalCost,
            status = "เสร็จสิ้น"
        )

        assertEquals(600.0, record.totalCost, 0.001)
        assertEquals("เสร็จสิ้น", record.status)
    }

    @Test
    fun testInventoryLowStockDetection() {
        val normalItem = InventoryEntity(
            id = 1,
            partNo = "HON-OIL-01",
            name = "น้ำมันเครื่อง Honda 0.8L",
            category = "oil",
            categoryLabel = "น้ำมันเครื่อง",
            stock = 15,
            minThreshold = 5,
            price = 140.0,
            costPrice = 95.0
        )

        val lowStockItem = InventoryEntity(
            id = 2,
            partNo = "NGK-CPR6EA",
            name = "หัวเทียน NGK CPR6EA-9",
            category = "ignition",
            categoryLabel = "ระบบไฟ",
            stock = 2,
            minThreshold = 5,
            price = 90.0,
            costPrice = 50.0
        )

        assertFalse("Normal item should not be low stock", normalItem.stock <= normalItem.minThreshold)
        assertTrue("Low stock item should trigger alert", lowStockItem.stock <= lowStockItem.minThreshold)

        // Profit calculation
        val normalProfit = normalItem.price - normalItem.costPrice
        val lowStockProfit = lowStockItem.price - lowStockItem.costPrice
        assertEquals(45.0, normalProfit, 0.001)
        assertEquals(40.0, lowStockProfit, 0.001)
    }
}
