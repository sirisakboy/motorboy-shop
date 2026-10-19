package com.example.motorboy

import com.example.motorboy.data.local.PrepopulatedData
import org.junit.Assert.*
import org.junit.Test

class PrepopulatedDataTest {

    @Test
    fun testFICodesIntegrity() {
        val fiCodes = PrepopulatedData.FI_CODES
        assertTrue("FI codes should not be empty", fiCodes.isNotEmpty())

        val hondaCodes = fiCodes.filter { it.brand.equals("Honda", ignoreCase = true) }
        val yamahaCodes = fiCodes.filter { it.brand.equals("Yamaha", ignoreCase = true) }

        assertTrue("Should contain Honda FI codes", hondaCodes.isNotEmpty())
        assertTrue("Should contain Yamaha FI codes", yamahaCodes.isNotEmpty())

        // Check common codes: Honda code 7 (EOT/ECT), Honda code 12 (Injector), Honda code 8 (TP)
        assertTrue(hondaCodes.any { it.code == 7 })
        assertTrue(hondaCodes.any { it.code == 12 })
        assertTrue(hondaCodes.any { it.code == 8 })

        // Check each FI code has sensor name, symptoms, and check points
        fiCodes.forEach { fi ->
            assertFalse("Sensor should not be blank", fi.sensor.isBlank())
            assertFalse("Symptom should not be blank", fi.symptom.isBlank())
            assertTrue("Checkpoints should have items", fi.checkPoints.isNotEmpty())
            assertFalse("Solution should not be blank", fi.solution.isBlank())
        }
    }

    @Test
    fun testTorqueSpecsIntegrity() {
        val specs = PrepopulatedData.TORQUE_SPECS
        assertTrue("Torque specs should not be empty", specs.isNotEmpty())

        specs.forEach { spec ->
            assertFalse("Model should not be blank", spec.model.isBlank())
            assertFalse("Part name should not be blank", spec.partName.isBlank())
            assertFalse("Torque Nm should not be blank", spec.torqueNm.isBlank())
            assertFalse("Bolt size should not be blank", spec.boltSize.isBlank())
        }
    }

    @Test
    fun testValveSpecsIntegrity() {
        val valveSpecs = PrepopulatedData.VALVE_SPECS
        assertTrue("Valve specs should not be empty", valveSpecs.isNotEmpty())

        // Verify common models are present
        val models = valveSpecs.map { it.model }
        assertTrue(models.any { it.contains("Wave 110i", ignoreCase = true) })
        assertTrue(models.any { it.contains("PCX", ignoreCase = true) || it.contains("Click", ignoreCase = true) })

        valveSpecs.forEach { spec ->
            assertFalse("Intake clearance should not be blank", spec.intakeMm.isBlank())
            assertFalse("Exhaust clearance should not be blank", spec.exhaustMm.isBlank())
        }
    }

    @Test
    fun testSparkPlugSpecsIntegrity() {
        val sparkSpecs = PrepopulatedData.SPARK_PLUG_SPECS
        assertTrue("Spark plug specs should not be empty", sparkSpecs.isNotEmpty())

        sparkSpecs.forEach { spec ->
            assertFalse("Condition should not be blank", spec.condition.isBlank())
            assertFalse("Color hex should not be blank", spec.colorHex.isBlank())
            assertTrue("Causes should not be empty", spec.causes.isNotEmpty())
            assertFalse("Solution should not be blank", spec.solution.isBlank())
        }
    }

    @Test
    fun testKnowledgeArticlesIntegrity() {
        val articles = PrepopulatedData.KNOWLEDGE_ARTICLES
        assertTrue("Articles should not be empty", articles.isNotEmpty())

        articles.forEach { article ->
            assertFalse("Article ID should not be blank", article.id.isBlank())
            assertFalse("Title should not be blank", article.title.isBlank())
            assertFalse("Summary should not be blank", article.summary.isBlank())
            assertTrue("Steps should have instructions", article.steps.isNotEmpty())
        }
    }

    @Test
    fun testInitialInventoryItems() {
        val items = PrepopulatedData.INITIAL_INVENTORY_ITEMS
        assertTrue("Initial inventory should not be empty", items.isNotEmpty())

        items.forEach { item ->
            assertFalse("Part name should not be blank", item.name.isBlank())
            assertTrue("Price should be >= 0", item.price >= 0)
            assertTrue("Stock should be >= 0", item.stock >= 0)
        }
    }
}
