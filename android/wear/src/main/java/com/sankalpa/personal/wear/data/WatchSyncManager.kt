package com.sankalpa.personal.wear.data

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

/**
 * Coordinates local watch SQLite persistence, offline outbox queuing, automatic
 * Wearable Data Layer sync, background reconciliation, and phone config synchronization.
 */
class WatchSyncManager private constructor(context: Context) {
    private val appContext = context.applicationContext
    private val db = WatchDatabaseHelper.getInstance(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val syncMutex = Mutex()
    private val client = WearDataLayerClient(
        context = appContext,
        onCapabilityBecameReachable = { triggerBackgroundSync("capability_reachable") },
        onDataConfigReceived = { version, json -> applyConfigDataJson(version, json) },
        onDataLedgerAckReceived = { ackJson -> applyLedgerAckJson(ackJson) }
    )

    private val _watchConfig = MutableStateFlow(db.loadCachedConfig())
    val watchConfig: StateFlow<WatchConfig> = _watchConfig.asStateFlow()

    private val _recentEntries = MutableStateFlow(db.getRecentEntries())
    val recentEntries: StateFlow<List<LocalWatchEntry>> = _recentEntries.asStateFlow()

    private val _pendingCount = MutableStateFlow(db.getPendingCount())
    val pendingCount: StateFlow<Int> = _pendingCount.asStateFlow()

    private val _isSyncing = MutableStateFlow(false)
    val isSyncing: StateFlow<Boolean> = _isSyncing.asStateFlow()

    private val _connectionState = MutableStateFlow(ConnectionState.CHECKING)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    private val _diagnostics = MutableStateFlow(
        client.currentDiagnostics.copy(
            pendingWatchCount = db.getPendingCount(),
            lastSyncAt = db.getMeta(META_LAST_SYNC_AT)
        )
    )
    val diagnostics: StateFlow<WatchDiagnostics> = _diagnostics.asStateFlow()

    private val _lastSyncAt = MutableStateFlow(db.getMeta(META_LAST_SYNC_AT))
    val lastSyncAt: StateFlow<String?> = _lastSyncAt.asStateFlow()

    private val _lastKnownBalance = MutableStateFlow(db.getMeta(META_LAST_BALANCE)?.toDoubleOrNull())
    val lastKnownBalance: StateFlow<Double?> = _lastKnownBalance.asStateFlow()

    private val _syncLogs = MutableStateFlow(db.getRecentLogs())
    val syncLogs: StateFlow<List<WatchSyncLog>> = _syncLogs.asStateFlow()

    companion object {
        private const val TAG = "WatchSyncManager"
        private const val META_LAST_SYNC_AT = "last_sync_at"
        private const val META_LAST_BALANCE = "last_known_balance"

        private val PERMANENT_ERROR_CODES = setOf(
            "TYPE_DISABLED",
            "VALIDATION_FAILED",
            "MALFORMED_REQUEST",
            "UNSUPPORTED_PROTOCOL"
        )

        @Volatile
        private var instance: WatchSyncManager? = null

        fun getInstance(context: Context): WatchSyncManager {
            return instance ?: synchronized(this) {
                instance ?: WatchSyncManager(context).also { instance = it }
            }
        }
    }

    fun reloadFromLocalDb() {
        _watchConfig.value = db.loadCachedConfig()
        _recentEntries.value = db.getRecentEntries()
        val pending = db.getPendingCount()
        _pendingCount.value = pending
        val lastSync = db.getMeta(META_LAST_SYNC_AT)
        _lastSyncAt.value = lastSync
        _lastKnownBalance.value = db.getMeta(META_LAST_BALANCE)?.toDoubleOrNull()
        _syncLogs.value = db.getRecentLogs()
        _diagnostics.value = client.currentDiagnostics.copy(
            pendingWatchCount = pending,
            lastSyncAt = lastSync
        )
    }

    /**
     * Immediately persists an entry on the watch in SQLite with its exact recorded timestamp
     * and unique UUIDs, updates local UI flows, schedules fallback JobScheduler retry, and
     * asynchronously attempts sync if the phone is reachable.
     *
     * Never requires the phone to be connected or the phone app to be open.
     */
    suspend fun saveEntryLocallyAndTriggerSync(
        item: WatchTypeItem,
        quantity: Double,
        intensity: String? = null
    ): LocalWatchEntry = withContext(Dispatchers.IO) {
        val now = WatchDatabaseHelper.nowIso()
        val clientRequestId = UUID.randomUUID().toString()
        val recordId = (if (item.isPunya) "act_" else "cns_") + UUID.randomUUID().toString()
        val cfg = _watchConfig.value
        val effectiveIntensity = if (item.hasIntensityMultiplier) (intensity ?: "moderate") else null
        val estimatedKarma = WatchKarmaEstimator.estimateKarma(item, quantity, cfg, effectiveIntensity)

        val entry = LocalWatchEntry(
            clientRequestId = clientRequestId,
            recordId = recordId,
            category = if (item.isPunya) "punya" else "papa",
            typeId = item.id,
            typeName = item.name,
            calculationMethod = item.calculationMethod,
            unitName = item.unitName,
            quantityValue = quantity,
            intensity = effectiveIntensity,
            configVersion = cfg.configVersion,
            timestamp = now,
            createdAt = now,
            updatedAt = now,
            syncStatus = SyncStatus.PENDING,
            syncStage = SyncStage.WATCH_LOCAL,
            estimatedKarma = estimatedKarma,
            authoritativeKarma = null,
            phoneTransactionId = null,
            breakdown = "Queued locally on watch",
            isDeletedOnPhone = false,
            retryCount = 0
        )

        db.insertLocalEntry(entry)
        db.appendLog("INFO", "Saved locally: ${item.name} (${entry.formattedQuantity()} ${item.unitName})")
        reloadFromLocalDb()

        WatchSyncJobService.scheduleSync(appContext)
        scope.launch {
            syncAllNow("entry_saved")
        }

        entry
    }

    suspend fun refreshConnectionAndConfigs() {
        syncAllNow("manual_refresh")
    }

    /**
     * Runs a serialized end-to-end sync cycle:
     *  1. Pulls any queued DataClient config & ledger reconciliation receipts.
     *  2. Probes phone reachability (READY / PHONE_BACKGROUND_READY / DISCONNECTED).
     *  3. Pulls latest config snapshot from phone (live WebView or phone SQLite cache).
     *  4. Uploads pending watch outbox entries sequentially (idempotent via clientRequestId).
     *  5. Reconciles any PHONE_INBOX_STORED entries to learn final Karma & balance.
     */
    suspend fun syncAllNow(reason: String = "auto"): Unit = withContext(Dispatchers.IO) {
        syncMutex.withLock {
            _isSyncing.value = true
            try {
                // 1. Always read DataClient items first (they work as soon as Wearable link syncs)
                client.pullConfigFromDataClient()?.let { (cfg, rawJson) ->
                    db.saveConfigCache(cfg.configVersion, rawJson)
                }
                client.pullLedgerAckFromDataClient()?.let { ack ->
                    applyLedgerAckObject(ack)
                }

                // 2. Check phone connectivity & ping
                val connState = client.checkConnectionStatus()
                _connectionState.value = connState

                if (connState == ConnectionState.DISCONNECTED) {
                    if (db.getPendingCount() > 0) {
                        WatchSyncJobService.scheduleSync(appContext)
                    }
                    reloadFromLocalDb()
                    return@withLock
                }

                var didSyncData = false

                // 3. Refresh latest phone config snapshot
                client.fetchConfigsRaw()?.let { (cfg, rawJson) ->
                    db.saveConfigCache(cfg.configVersion, rawJson)
                    didSyncData = true
                }

                // 4. Upload pending watch entries (oldest first)
                val pendingEntries = db.getPendingEntries()
                for (entry in pendingEntries) {
                    val result = client.submitLocalEntry(entry)
                    if (result.success) {
                        didSyncData = true
                        if (result.deletedOnPhone) {
                            db.markDeletedOnPhone(entry.clientRequestId)
                            db.appendLog("INFO", "Entry deleted on phone: ${entry.typeName}")
                        } else if (result.syncStage == SyncStage.PHONE_LEDGER_COMMITTED) {
                            db.markSynced(
                                clientRequestId = entry.clientRequestId,
                                syncStage = SyncStage.PHONE_LEDGER_COMMITTED,
                                authoritativeKarma = result.pointsAwarded,
                                transactionId = result.transactionId,
                                breakdown = result.breakdown
                            )
                            db.setMeta(META_LAST_BALANCE, result.resultingBalance.toString())
                            db.appendLog("INFO", "Synced to ledger: ${entry.typeName} (${result.pointsAwarded.toInt()} Karma)")
                        } else {
                            // Persisted in phone SQLite inbox while phone UI is closed
                            db.markSynced(
                                clientRequestId = entry.clientRequestId,
                                syncStage = SyncStage.PHONE_INBOX_STORED,
                                authoritativeKarma = null,
                                transactionId = result.transactionId,
                                breakdown = result.breakdown
                            )
                            db.appendLog("INFO", "Synced to phone inbox: ${entry.typeName}")
                        }
                    } else {
                        val isPermanent = result.errorCode in PERMANENT_ERROR_CODES
                        db.markAttemptFailed(
                            clientRequestId = entry.clientRequestId,
                            errorMessage = result.errorMessage ?: result.errorCode ?: "Sync error",
                            permanent = isPermanent
                        )
                        db.appendLog(
                            if (isPermanent) "ERROR" else "WARN",
                            "Sync failed (${entry.typeName}): ${result.errorCode ?: result.errorMessage}"
                        )
                        if (!isPermanent) {
                            // Transient failure (disconnect/timeout) — stop batch and retry later
                            break
                        }
                    }
                }

                // 5. Reconcile entries waiting in PHONE_INBOX_STORED
                val waitingAck = db.getInboxStoredEntriesNeedingCommitAck()
                if (waitingAck.isNotEmpty()) {
                    val recPayload = client.reconcileStatus(waitingAck.map { it.clientRequestId })
                    val statuses = recPayload?.optJSONArray("statuses")
                    if (statuses != null) {
                        didSyncData = true
                        for (i in 0 until statuses.length()) {
                            val stObj = statuses.optJSONObject(i) ?: continue
                            val cid = stObj.optString("clientRequestId", "")
                            if (cid.isEmpty()) continue
                            when (stObj.optString("state")) {
                                "COMMITTED" -> {
                                    val pts = stObj.optDouble("pointsAwarded", 0.0)
                                    val txId = stObj.optString("transactionId", "")
                                    val breakdown = stObj.optString("breakdown", "")
                                    val updatedAt = stObj.optString("updatedAt", "")
                                    db.applyPhoneReconciliationReceipt(cid, pts, txId, breakdown, updatedAt.ifEmpty { null })
                                    if (stObj.has("resultingBalance")) {
                                        db.setMeta(META_LAST_BALANCE, stObj.optDouble("resultingBalance", 0.0).toString())
                                    }
                                }
                                "DELETED" -> db.markDeletedOnPhone(cid)
                                "REJECTED" -> {
                                    val msg = stObj.optString("errorMessage", "Rejected by phone ledger rules")
                                    db.markAttemptFailed(cid, msg, permanent = true)
                                }
                            }
                        }
                    }
                }

                if (didSyncData || pendingEntries.isEmpty()) {
                    db.setMeta(META_LAST_SYNC_AT, WatchDatabaseHelper.nowIso())
                }

                if (db.getPendingCount() > 0) {
                    WatchSyncJobService.scheduleSync(appContext)
                } else {
                    WatchSyncJobService.cancelSync(appContext)
                }

                reloadFromLocalDb()
            } catch (e: Exception) {
                Log.e(TAG, "Exception during syncAllNow ($reason)", e)
                db.appendLog("ERROR", "Sync error ($reason): ${e.message}")
                reloadFromLocalDb()
            } finally {
                _isSyncing.value = false
            }
        }
    }

    fun applyConfigDataJson(configVersion: String, configJson: String) {
        scope.launch {
            syncMutex.withLock {
                try {
                    WatchConfig.fromJson(configJson, isFallback = false)
                    db.saveConfigCache(configVersion, configJson)
                    db.appendLog("INFO", "Updated activity config ($configVersion) from phone")
                    reloadFromLocalDb()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed applying DataClient config JSON", e)
                }
            }
        }
    }

    fun applyLedgerAckJson(ackJson: String) {
        scope.launch {
            syncMutex.withLock {
                try {
                    val obj = JSONObject(ackJson)
                    applyLedgerAckObject(obj)
                    db.setMeta(META_LAST_SYNC_AT, WatchDatabaseHelper.nowIso())
                    reloadFromLocalDb()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed applying DataClient ledger_ack JSON", e)
                }
            }
        }
    }

    private fun applyLedgerAckObject(obj: JSONObject) {
        if (obj.has("latestBalance") && !obj.isNull("latestBalance")) {
            val bal = obj.optDouble("latestBalance", Double.NaN)
            if (!bal.isNaN()) {
                db.setMeta(META_LAST_BALANCE, bal.toString())
            }
        }

        val committed = obj.optJSONArray("committedReceipts")
        if (committed != null) {
            for (i in 0 until committed.length()) {
                val r = committed.optJSONObject(i) ?: continue
                val cid = r.optString("clientRequestId", "")
                if (cid.isEmpty()) continue
                db.applyPhoneReconciliationReceipt(
                    clientRequestId = cid,
                    authoritativeKarma = r.optDouble("pointsAwarded", 0.0),
                    transactionId = r.optString("transactionId", ""),
                    breakdown = r.optString("breakdown", ""),
                    phoneUpdatedAt = r.optString("updatedAt", "").ifEmpty { null }
                )
            }
        }

        val deleted = obj.optJSONArray("deletedClientRequestIds")
        if (deleted != null) {
            for (i in 0 until deleted.length()) {
                val cid = deleted.optString(i, "")
                if (cid.isNotEmpty()) {
                    db.markDeletedOnPhone(cid)
                }
            }
        }
    }

    fun retryRejectedEntry(clientRequestId: String) {
        scope.launch {
            db.retryRejectedEntry(clientRequestId)
            db.appendLog("INFO", "Re-queued entry $clientRequestId for sync")
            reloadFromLocalDb()
            syncAllNow("manual_retry")
        }
    }

    fun triggerBackgroundSync(reason: String) {
        scope.launch {
            syncAllNow(reason)
        }
    }
}
