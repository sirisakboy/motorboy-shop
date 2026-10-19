package com.example.motorboy.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.sqlite.db.SupportSQLiteDatabase
import com.example.motorboy.data.model.CustomerEntity
import com.example.motorboy.data.model.InventoryEntity
import com.example.motorboy.data.model.RepairRecordEntity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@Database(
    entities = [
        CustomerEntity::class,
        RepairRecordEntity::class,
        InventoryEntity::class
    ],
    version = 1,
    exportSchema = false
)
abstract class MotorBoyDatabase : RoomDatabase() {

    abstract fun customerDao(): CustomerDao
    abstract fun repairRecordDao(): RepairRecordDao
    abstract fun inventoryDao(): InventoryDao

    companion object {
        @Volatile
        private var INSTANCE: MotorBoyDatabase? = null

        fun getDatabase(context: Context, scope: CoroutineScope): MotorBoyDatabase {
            return INSTANCE ?: synchronized(this) {
                val instance = Room.databaseBuilder(
                    context.applicationContext,
                    MotorBoyDatabase::class.java,
                    "motorboy_database"
                )
                    .addCallback(DatabaseCallback(scope))
                    .fallbackToDestructiveMigration()
                    .build()
                INSTANCE = instance
                instance
            }
        }

        private class DatabaseCallback(
            private val scope: CoroutineScope
        ) : RoomDatabase.Callback() {
            override fun onCreate(db: SupportSQLiteDatabase) {
                super.onCreate(db)
                INSTANCE?.let { database ->
                    scope.launch(Dispatchers.IO) {
                        populateDatabase(database)
                    }
                }
            }

            suspend fun populateDatabase(db: MotorBoyDatabase) {
                // Populate initial inventory
                db.inventoryDao().insertAll(PrepopulatedData.INITIAL_INVENTORY_ITEMS)

                // Populate initial customers and repair records
                for (customer in PrepopulatedData.INITIAL_CUSTOMERS) {
                    db.customerDao().insertCustomer(customer)
                }
                for (record in PrepopulatedData.INITIAL_REPAIR_RECORDS) {
                    db.repairRecordDao().insertRecord(record)
                }
            }
        }
    }
}
