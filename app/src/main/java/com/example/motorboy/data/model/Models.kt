package com.example.motorboy.data.model

import androidx.room.Entity
import androidx.room.PrimaryKey

data class FICode(
    val brand: String,
    val code: Int,
    val sensor: String,
    val symptom: String,
    val checkPoints: List<String>,
    val solution: String
)

data class TorqueSpec(
    val id: String,
    val model: String,
    val brand: String,
    val partName: String,
    val torqueNm: String,
    val torqueKgf: String,
    val boltSize: String,
    val category: String,
    val note: String = ""
)

data class ValveSpec(
    val model: String,
    val brand: String,
    val intakeMm: String,
    val exhaustMm: String,
    val sparkPlugGap: String = "0.8 - 0.9 mm",
    val notes: String = ""
)

data class SparkPlugSpec(
    val condition: String,
    val colorName: String,
    val colorHex: String,
    val symptom: String,
    val causes: List<String>,
    val solution: String
)

data class KnowledgeArticle(
    val id: String,
    val category: String,
    val categoryLabel: String,
    val title: String,
    val summary: String,
    val difficulty: String,
    val symptoms: List<String> = emptyList(),
    val toolsNeeded: List<String> = emptyList(),
    val steps: List<String>,
    val proTips: List<String> = emptyList()
)

@Entity(tableName = "customers")
data class CustomerEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,
    val name: String,
    val phone: String,
    val bikeModel: String,
    val licensePlate: String,
    val note: String = "",
    val createdAt: Long = System.currentTimeMillis()
)

@Entity(tableName = "repair_records")
data class RepairRecordEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,
    val customerId: Long = 0,
    val customerName: String,
    val bikeModel: String,
    val licensePlate: String,
    val description: String,
    val partsUsed: String = "",
    val partsCost: Double = 0.0,
    val laborCost: Double = 0.0,
    val totalCost: Double = 0.0,
    val status: String = "เสร็จสิ้น", // กำลังซ่อม, รออะไหล่, เสร็จสิ้น
    val date: Long = System.currentTimeMillis()
)

@Entity(tableName = "inventory")
data class InventoryEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,
    val partNo: String,
    val name: String,
    val category: String,
    val categoryLabel: String,
    val stock: Int,
    val minThreshold: Int,
    val unit: String = "ชิ้น",
    val price: Double,
    val costPrice: Double = 0.0,
    val location: String = "ชั้นวาง",
    val compatibleModels: String = "",
    val lastUpdated: Long = System.currentTimeMillis()
)

data class ChatMessage(
    val id: String = java.util.UUID.randomUUID().toString(),
    val role: String, // "user", "assistant", "system"
    val content: String,
    val timestamp: String,
    val isDiagnostic: Boolean = false,
    val diagnosticData: String? = null
)

data class InvoiceItem(
    val id: String = java.util.UUID.randomUUID().toString(),
    val name: String,
    val quantity: Int = 1,
    val unitPrice: Double,
    val isLabor: Boolean = false
) {
    val total: Double get() = quantity * unitPrice
}
