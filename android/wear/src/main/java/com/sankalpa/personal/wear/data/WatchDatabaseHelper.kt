package com.sankalpa.personal.wear.data

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Persistent SQLite storage on the Wear OS watch.
 * Survives watch restarts, Bluetooth disconnects, and multi-day offline periods.
 * Stores:
 *  - Cached WatchConfig synced from phone
 *  - Watch-originated activity & consumption entries with sync outbox state
 *  - Sync metadata (last sync time, last known balance)
 *  - Diagnostic sync logs
 */
class WatchDatabaseHelper private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    companion object {
        private const val TAG = "WatchDatabaseHelper"
        private const val DB_NAME = "sankalpa_watch_local.db"
        private const val DB_VERSION = 1

        @Volatile
        private var instance: WatchDatabaseHelper? = null

        fun getInstance(context: Context): WatchDatabaseHelper {
            return instance ?: synchronized(this) {
                instance ?: WatchDatabaseHelper(context).also { instance = it }
            }
        }

        fun nowIso(): String {
            val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            sdf.timeZone = TimeZone.getTimeZone("UTC")
            return sdf.format(Date())
        }
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS watch_config_cache (
                id INTEGER PRIMARY KEY,
                config_version TEXT NOT NULL,
                config_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS watch_entries (
                client_request_id TEXT PRIMARY KEY,
                record_id TEXT NOT NULL,
                category TEXT NOT NULL,
                type_id TEXT NOT NULL,
                type_name TEXT NOT NULL,
                calculation_method TEXT NOT NULL,
                unit_name TEXT NOT NULL,
                quantity_value REAL NOT NULL,
                intensity TEXT,
                config_version TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                sync_status TEXT NOT NULL,
                sync_stage TEXT NOT NULL,
                estimated_karma REAL NOT NULL,
                authoritative_karma REAL,
                phone_transaction_id TEXT,
                breakdown TEXT NOT NULL,
                is_deleted_on_phone INTEGER NOT NULL DEFAULT 0,
                retry_count INTEGER NOT NULL DEFAULT 0,
                last_attempt_at TEXT,
                last_error TEXT
            )
            """.trimIndent()
        )

        db.execSQL(
            "CREATE INDEX IF NOT EXISTS idx_watch_entries_sync_ts ON watch_entries(sync_status, timestamp ASC)"
        )
        db.execSQL(
            "CREATE INDEX IF NOT EXISTS idx_watch_entries_ts_desc ON watch_entries(timestamp DESC)"
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS watch_sync_meta (
                meta_key TEXT PRIMARY KEY,
                meta_value TEXT NOT NULL
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS watch_sync_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                level TEXT NOT NULL,
                message TEXT NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Preserve user data on future schema upgrades
    }

    @Synchronized
    fun saveConfigCache(configVersion: String, configJson: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("id", 1)
            put("config_version", configVersion)
            put("config_json", configJson)
            put("updated_at", nowIso())
        }
        db.insertWithOnConflict("watch_config_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun loadCachedConfig(): WatchConfig {
        val db = readableDatabase
        db.rawQuery(
            "SELECT config_json FROM watch_config_cache WHERE id = 1 LIMIT 1",
            null
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                val json = cursor.getString(0)
                try {
                    return WatchConfig.fromJson(json, isFallback = false)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed parsing cached WatchConfig; using fallback defaults", e)
                }
            }
        }
        return WatchConfig.defaultFallback()
    }

    @Synchronized
    fun hasSyncedPhoneConfig(): Boolean {
        val db = readableDatabase
        db.rawQuery("SELECT 1 FROM watch_config_cache WHERE id = 1 LIMIT 1", null).use { c ->
            return c.moveToFirst()
        }
    }

    @Synchronized
    fun insertLocalEntry(entry: LocalWatchEntry) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("client_request_id", entry.clientRequestId)
            put("record_id", entry.recordId)
            put("category", entry.category)
            put("type_id", entry.typeId)
            put("type_name", entry.typeName)
            put("calculation_method", entry.calculationMethod)
            put("unit_name", entry.unitName)
            put("quantity_value", entry.quantityValue)
            put("intensity", entry.intensity)
            put("config_version", entry.configVersion)
            put("timestamp", entry.timestamp)
            put("created_at", entry.createdAt)
            put("updated_at", entry.updatedAt)
            put("sync_status", entry.syncStatus.name)
            put("sync_stage", entry.syncStage.name)
            put("estimated_karma", entry.estimatedKarma)
            if (entry.authoritativeKarma != null) {
                put("authoritative_karma", entry.authoritativeKarma)
            } else {
                putNull("authoritative_karma")
            }
            put("phone_transaction_id", entry.phoneTransactionId)
            put("breakdown", entry.breakdown)
            put("is_deleted_on_phone", if (entry.isDeletedOnPhone) 1 else 0)
            put("retry_count", entry.retryCount)
            put("last_attempt_at", entry.lastAttemptAt)
            put("last_error", entry.lastError)
        }
        db.insertWithOnConflict("watch_entries", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
    }

    @Synchronized
    fun getEntry(clientRequestId: String): LocalWatchEntry? {
        val db = readableDatabase
        db.rawQuery(
            "SELECT * FROM watch_entries WHERE client_request_id = ? LIMIT 1",
            arrayOf(clientRequestId)
        ).use { c ->
            if (c.moveToFirst()) return readEntry(c)
        }
        return null
    }

    @Synchronized
    fun getPendingEntries(): List<LocalWatchEntry> {
        val list = mutableListOf<LocalWatchEntry>()
        val db = readableDatabase
        db.rawQuery(
            "SELECT * FROM watch_entries WHERE sync_status = ? AND is_deleted_on_phone = 0 ORDER BY timestamp ASC, created_at ASC",
            arrayOf(SyncStatus.PENDING.name)
        ).use { c ->
            while (c.moveToNext()) {
                list.add(readEntry(c))
            }
        }
        return list
    }

    @Synchronized
    fun getInboxStoredEntriesNeedingCommitAck(): List<LocalWatchEntry> {
        val list = mutableListOf<LocalWatchEntry>()
        val db = readableDatabase
        db.rawQuery(
            "SELECT * FROM watch_entries WHERE sync_status = ? AND sync_stage = ? AND is_deleted_on_phone = 0 ORDER BY timestamp ASC",
            arrayOf(SyncStatus.SYNCED.name, SyncStage.PHONE_INBOX_STORED.name)
        ).use { c ->
            while (c.moveToNext()) {
                list.add(readEntry(c))
            }
        }
        return list
    }

    @Synchronized
    fun getRecentEntries(limit: Int = 50): List<LocalWatchEntry> {
        val list = mutableListOf<LocalWatchEntry>()
        val db = readableDatabase
        db.rawQuery(
            "SELECT * FROM watch_entries WHERE is_deleted_on_phone = 0 ORDER BY timestamp DESC, created_at DESC LIMIT ?",
            arrayOf(limit.toString())
        ).use { c ->
            while (c.moveToNext()) {
                list.add(readEntry(c))
            }
        }
        return list
    }

    @Synchronized
    fun getPendingCount(): Int {
        val db = readableDatabase
        db.rawQuery(
            "SELECT COUNT(*) FROM watch_entries WHERE sync_status = ? AND is_deleted_on_phone = 0",
            arrayOf(SyncStatus.PENDING.name)
        ).use { c ->
            if (c.moveToFirst()) return c.getInt(0)
        }
        return 0
    }

    @Synchronized
    fun markSynced(
        clientRequestId: String,
        syncStage: SyncStage,
        authoritativeKarma: Double?,
        transactionId: String?,
        breakdown: String?
    ) {
        val now = nowIso()
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("sync_status", SyncStatus.SYNCED.name)
            put("sync_stage", syncStage.name)
            if (authoritativeKarma != null) {
                put("authoritative_karma", authoritativeKarma)
            }
            if (!transactionId.isNullOrEmpty()) {
                put("phone_transaction_id", transactionId)
            }
            if (!breakdown.isNullOrEmpty()) {
                put("breakdown", breakdown)
            }
            put("last_attempt_at", now)
            putNull("last_error")
            put("updated_at", now)
        }
        db.update("watch_entries", cv, "client_request_id = ?", arrayOf(clientRequestId))
    }

    @Synchronized
    fun markAttemptFailed(clientRequestId: String, errorMessage: String, permanent: Boolean) {
        val now = nowIso()
        val db = writableDatabase
        val existing = getEntry(clientRequestId)
        val nextRetry = (existing?.retryCount ?: 0) + 1
        val cv = ContentValues().apply {
            put("sync_status", if (permanent) SyncStatus.REJECTED.name else SyncStatus.PENDING.name)
            put("retry_count", nextRetry)
            put("last_attempt_at", now)
            put("last_error", errorMessage)
            put("updated_at", now)
        }
        db.update("watch_entries", cv, "client_request_id = ?", arrayOf(clientRequestId))
    }

    @Synchronized
    fun retryRejectedEntry(clientRequestId: String) {
        val now = nowIso()
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("sync_status", SyncStatus.PENDING.name)
            put("sync_stage", SyncStage.WATCH_LOCAL.name)
            putNull("last_error")
            put("updated_at", now)
        }
        db.update("watch_entries", cv, "client_request_id = ?", arrayOf(clientRequestId))
    }

    @Synchronized
    fun applyPhoneReconciliationReceipt(
        clientRequestId: String,
        authoritativeKarma: Double,
        transactionId: String,
        breakdown: String?,
        phoneUpdatedAt: String?
    ) {
        val existing = getEntry(clientRequestId) ?: return
        // Do not overwrite newer local updates if phone timestamp is older
        if (!phoneUpdatedAt.isNullOrEmpty() && existing.updatedAt > phoneUpdatedAt &&
            existing.syncStage == SyncStage.PHONE_LEDGER_COMMITTED
        ) {
            return
        }
        val now = nowIso()
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("sync_status", SyncStatus.SYNCED.name)
            put("sync_stage", SyncStage.PHONE_LEDGER_COMMITTED.name)
            put("authoritative_karma", authoritativeKarma)
            if (transactionId.isNotEmpty()) {
                put("phone_transaction_id", transactionId)
            }
            if (!breakdown.isNullOrEmpty()) {
                put("breakdown", breakdown)
            }
            put("updated_at", phoneUpdatedAt ?: now)
        }
        db.update("watch_entries", cv, "client_request_id = ?", arrayOf(clientRequestId))
    }

    @Synchronized
    fun markDeletedOnPhone(clientRequestId: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("is_deleted_on_phone", 1)
            put("sync_status", SyncStatus.SYNCED.name)
            put("sync_stage", SyncStage.PHONE_LEDGER_COMMITTED.name)
            put("updated_at", nowIso())
        }
        db.update("watch_entries", cv, "client_request_id = ?", arrayOf(clientRequestId))
    }

    @Synchronized
    fun setMeta(key: String, value: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("meta_key", key)
            put("meta_value", value)
        }
        db.insertWithOnConflict("watch_sync_meta", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun getMeta(key: String): String? {
        val db = readableDatabase
        db.rawQuery(
            "SELECT meta_value FROM watch_sync_meta WHERE meta_key = ? LIMIT 1",
            arrayOf(key)
        ).use { c ->
            if (c.moveToFirst()) return c.getString(0)
        }
        return null
    }

    @Synchronized
    fun appendLog(level: String, message: String) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("timestamp", nowIso())
            put("level", level)
            put("message", message)
        }
        db.insert("watch_sync_logs", null, cv)
        // Trim logs beyond latest 60 rows
        db.execSQL(
            "DELETE FROM watch_sync_logs WHERE id NOT IN (SELECT id FROM watch_sync_logs ORDER BY id DESC LIMIT 60)"
        )
    }

    @Synchronized
    fun getRecentLogs(limit: Int = 25): List<WatchSyncLog> {
        val list = mutableListOf<WatchSyncLog>()
        val db = readableDatabase
        db.rawQuery(
            "SELECT id, timestamp, level, message FROM watch_sync_logs ORDER BY id DESC LIMIT ?",
            arrayOf(limit.toString())
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    WatchSyncLog(
                        id = c.getLong(0),
                        timestamp = c.getString(1),
                        level = c.getString(2),
                        message = c.getString(3)
                    )
                )
            }
        }
        return list
    }

    private fun readEntry(c: Cursor): LocalWatchEntry {
        val statusStr = c.getString(c.getColumnIndexOrThrow("sync_status"))
        val stageStr = c.getString(c.getColumnIndexOrThrow("sync_stage"))
        val authIdx = c.getColumnIndexOrThrow("authoritative_karma")
        return LocalWatchEntry(
            clientRequestId = c.getString(c.getColumnIndexOrThrow("client_request_id")),
            recordId = c.getString(c.getColumnIndexOrThrow("record_id")),
            category = c.getString(c.getColumnIndexOrThrow("category")),
            typeId = c.getString(c.getColumnIndexOrThrow("type_id")),
            typeName = c.getString(c.getColumnIndexOrThrow("type_name")),
            calculationMethod = c.getString(c.getColumnIndexOrThrow("calculation_method")),
            unitName = c.getString(c.getColumnIndexOrThrow("unit_name")),
            quantityValue = c.getDouble(c.getColumnIndexOrThrow("quantity_value")),
            intensity = c.getString(c.getColumnIndexOrThrow("intensity")),
            configVersion = c.getString(c.getColumnIndexOrThrow("config_version")),
            timestamp = c.getString(c.getColumnIndexOrThrow("timestamp")),
            createdAt = c.getString(c.getColumnIndexOrThrow("created_at")),
            updatedAt = c.getString(c.getColumnIndexOrThrow("updated_at")),
            syncStatus = runCatching { SyncStatus.valueOf(statusStr) }.getOrDefault(SyncStatus.PENDING),
            syncStage = runCatching { SyncStage.valueOf(stageStr) }.getOrDefault(SyncStage.WATCH_LOCAL),
            estimatedKarma = c.getDouble(c.getColumnIndexOrThrow("estimated_karma")),
            authoritativeKarma = if (c.isNull(authIdx)) null else c.getDouble(authIdx),
            phoneTransactionId = c.getString(c.getColumnIndexOrThrow("phone_transaction_id")),
            breakdown = c.getString(c.getColumnIndexOrThrow("breakdown")) ?: "",
            isDeletedOnPhone = c.getInt(c.getColumnIndexOrThrow("is_deleted_on_phone")) == 1,
            retryCount = c.getInt(c.getColumnIndexOrThrow("retry_count")),
            lastAttemptAt = c.getString(c.getColumnIndexOrThrow("last_attempt_at")),
            lastError = c.getString(c.getColumnIndexOrThrow("last_error"))
        )
    }
}
