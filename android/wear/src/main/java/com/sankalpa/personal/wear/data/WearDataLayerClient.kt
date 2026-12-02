package com.sankalpa.personal.wear.data

import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.CapabilityInfo
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap

class WearDataLayerClient(
    private val context: Context,
    private val onCapabilityBecameReachable: (() -> Unit)? = null,
    private val onDataConfigReceived: ((String, String) -> Unit)? = null,
    private val onDataLedgerAckReceived: ((String) -> Unit)? = null
) {
    private val TAG = "WearDataLayerClient"
    private val appContext = context.applicationContext
    private val messageClient: MessageClient = Wearable.getMessageClient(appContext)
    private val nodeClient = Wearable.getNodeClient(appContext)
    private val capabilityClient: CapabilityClient = Wearable.getCapabilityClient(appContext)
    private val dataClient: DataClient = Wearable.getDataClient(appContext)

    companion object {
        const val PHONE_CAPABILITY = "sankalpa_phone_service"
        const val PATH_PING = "/sankalpa/ping"
        const val PATH_GET_CONFIGS = "/sankalpa/get_configs"
        const val PATH_CREATE_ENTRY = "/sankalpa/create_entry"
        const val PATH_RECONCILE_STATUS = "/sankalpa/reconcile_status"
        const val DATA_PATH_CONFIG = "/sankalpa/config"
        const val DATA_PATH_LEDGER_ACK = "/sankalpa/ledger_ack"
        private const val STATIC_TAG = "WearDataLayerClient"

        // Map of clientRequestId -> CompletableDeferred for awaiting asynchronous message responses
        private val pendingResponses = ConcurrentHashMap<String, CompletableDeferred<String>>()

        fun selectPreferredPhoneNode(
            capabilityNodes: List<NodeInfo>,
            connectedNodes: List<NodeInfo>
        ): Pair<String?, String> {
            val capNode = capabilityNodes.firstOrNull { it.isNearby } ?: capabilityNodes.firstOrNull()
            if (capNode != null) {
                return Pair(capNode.id, "CAPABILITY")
            }
            val connNode = connectedNodes.firstOrNull { it.isNearby } ?: connectedNodes.firstOrNull()
            if (connNode != null) {
                return Pair(connNode.id, "CONNECTED_NODES")
            }
            return Pair(null, "NONE")
        }

        fun dispatchIncomingMessage(path: String, rawData: ByteArray) {
            val jsonStr = String(rawData, StandardCharsets.UTF_8)
            Log.d(STATIC_TAG, "dispatchIncomingMessage on $path: $jsonStr")

            try {
                val root = JSONObject(jsonStr)
                val requestId = root.optString("clientRequestId", "")
                if (requestId.isNotEmpty()) {
                    val deferred = pendingResponses[requestId]
                    if (deferred != null && deferred.isActive) {
                        deferred.complete(jsonStr)
                    }
                }
            } catch (e: Exception) {
                Log.e(STATIC_TAG, "Error handling incoming message", e)
            }
        }
    }

    @Volatile
    var currentDiagnostics = WatchDiagnostics()
        private set

    private val messageListener = MessageClient.OnMessageReceivedListener { event: MessageEvent ->
        val rawData = event.data ?: return@OnMessageReceivedListener
        dispatchIncomingMessage(event.path, rawData)
    }

    private val capabilityListener = CapabilityClient.OnCapabilityChangedListener { info: CapabilityInfo ->
        if (info.name == PHONE_CAPABILITY && info.nodes.isNotEmpty()) {
            Log.i(TAG, "Foreground capability '$PHONE_CAPABILITY' changed (${info.nodes.size} reachable)")
            onCapabilityBecameReachable?.invoke()
        }
    }

    private val dataListener = DataClient.OnDataChangedListener { dataEvents: DataEventBuffer ->
        try {
            for (event in dataEvents) {
                if (event.type != DataEvent.TYPE_CHANGED) continue
                val path = event.dataItem.uri.path ?: continue
                val dataMap = DataMapItem.fromDataItem(event.dataItem).dataMap
                when (path) {
                    DATA_PATH_CONFIG -> {
                        val configJson = dataMap.getString("configJson")
                        val configVersion = dataMap.getString("configVersion") ?: "v1"
                        if (!configJson.isNullOrEmpty()) {
                            onDataConfigReceived?.invoke(configVersion, configJson)
                        }
                    }
                    DATA_PATH_LEDGER_ACK -> {
                        val ackJson = dataMap.getString("ackJson")
                        if (!ackJson.isNullOrEmpty()) {
                            onDataLedgerAckReceived?.invoke(ackJson)
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error in foreground DataClient listener", e)
        } finally {
            dataEvents.release()
        }
    }

    init {
        try {
            messageClient.addListener(messageListener)
                .addOnSuccessListener { Log.d(TAG, "Message listener registered successfully") }
                .addOnFailureListener { Log.e(TAG, "Failed to register message listener", it) }

            capabilityClient.addListener(capabilityListener, PHONE_CAPABILITY)
                .addOnSuccessListener { Log.d(TAG, "Capability listener registered for $PHONE_CAPABILITY") }
                .addOnFailureListener { Log.w(TAG, "Failed to register capability listener", it) }

            dataClient.addListener(dataListener)
                .addOnSuccessListener { Log.d(TAG, "DataClient listener registered") }
                .addOnFailureListener { Log.w(TAG, "Failed to register DataClient listener", it) }
        } catch (e: Exception) {
            Log.e(TAG, "Exception registering Wearable Data Layer listeners", e)
        }
    }

    fun release() {
        try {
            messageClient.removeListener(messageListener)
            capabilityClient.removeListener(capabilityListener, PHONE_CAPABILITY)
            dataClient.removeListener(dataListener)
        } catch (e: Exception) {
            Log.e(TAG, "Error removing Wearable Data Layer listeners", e)
        }
    }

    suspend fun getConnectedPhoneNode(): String? = withContext(Dispatchers.IO) {
        val (nodeId, _) = resolveTargetNode()
        nodeId
    }

    private suspend fun resolveTargetNode(): Pair<String?, String> {
        val capNodes = try {
            val capabilityInfo = capabilityClient.getCapability(
                PHONE_CAPABILITY,
                CapabilityClient.FILTER_REACHABLE
            ).await()
            capabilityInfo.nodes.map { NodeInfo(it.id, it.displayName, it.isNearby) }
        } catch (e: Exception) {
            Log.w(TAG, "Capability query for '$PHONE_CAPABILITY' failed: ${e.message}")
            emptyList()
        }

        if (capNodes.isNotEmpty()) {
            val resolved = selectPreferredPhoneNode(capNodes, emptyList())
            Log.i(TAG, "Resolved phone node via capability '$PHONE_CAPABILITY': ${resolved.first}")
            return resolved
        }

        return try {
            val nodes = nodeClient.connectedNodes.await()
            val connNodes = nodes.map { NodeInfo(it.id, it.displayName, it.isNearby) }
            val resolved = selectPreferredPhoneNode(emptyList(), connNodes)
            if (resolved.first != null) {
                Log.i(TAG, "Resolved phone node via connectedNodes fallback: ${resolved.first}")
            }
            resolved
        } catch (e: Exception) {
            Log.e(TAG, "Error querying connected nodes", e)
            Pair(null, "ERROR: ${e.message}")
        }
    }

    suspend fun runDiagnostics(): WatchDiagnostics = withContext(Dispatchers.IO) {
        var playStatus = "SUCCESS"
        var playStatusCode = ConnectionResult.SUCCESS
        var playAvailable = true

        try {
            val gApi = GoogleApiAvailability.getInstance()
            playStatusCode = gApi.isGooglePlayServicesAvailable(appContext)
            playAvailable = (playStatusCode == ConnectionResult.SUCCESS)
            playStatus = when (playStatusCode) {
                ConnectionResult.SUCCESS -> "SUCCESS (0)"
                ConnectionResult.SERVICE_MISSING -> "SERVICE_MISSING (1)"
                ConnectionResult.SERVICE_UPDATING -> "SERVICE_UPDATING (2)"
                ConnectionResult.SERVICE_VERSION_UPDATE_REQUIRED -> "VERSION_UPDATE_REQUIRED (2)"
                ConnectionResult.SERVICE_DISABLED -> "SERVICE_DISABLED (3)"
                ConnectionResult.SERVICE_INVALID -> "SERVICE_INVALID (9)"
                else -> "ERROR_CODE_$playStatusCode"
            }
        } catch (e: Exception) {
            playAvailable = false
            playStatus = "EXCEPTION: ${e.message}"
        }

        val connectedList = mutableListOf<NodeInfo>()
        try {
            val nodes = nodeClient.connectedNodes.await()
            for (n in nodes) {
                connectedList.add(NodeInfo(id = n.id, displayName = n.displayName, isNearby = n.isNearby))
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error fetching connectedNodes in diagnostics", e)
        }

        var capFound = false
        val capNodeIds = mutableListOf<String>()
        try {
            val capInfo = capabilityClient.getCapability(PHONE_CAPABILITY, CapabilityClient.FILTER_REACHABLE).await()
            for (n in capInfo.nodes) {
                capFound = true
                capNodeIds.add("${n.displayName} (${n.id})")
            }
        } catch (e: Exception) {
            Log.w(TAG, "Error fetching capability in diagnostics", e)
        }

        val (targetId, discoveryMethod) = resolveTargetNode()
        val targetName = connectedList.firstOrNull { it.id == targetId }?.displayName

        var pingSent = false
        var pingSuccess = false
        var pingLatency: Long = -1
        var phoneAppForeground = false
        var errorMsg: String? = null
        var errorDetail: String? = null

        if (targetId != null) {
            pingSent = true
            val pingStart = System.currentTimeMillis()
            val reqId = "diag_ping_" + System.currentTimeMillis()
            val pingReq = JSONObject().apply {
                put("protocolVersion", 1)
                put("messagePath", "/sankalpa/ping")
                put("clientRequestId", reqId)
            }

            val resp = sendAndWaitForResponse(targetId, "/sankalpa/ping", reqId, pingReq.toString(), timeoutMs = 4000)
            pingLatency = System.currentTimeMillis() - pingStart

            if (resp != null) {
                try {
                    val root = JSONObject(resp)
                    val status = root.optString("status")
                    if (status == "success") {
                        pingSuccess = true
                        val p = root.optJSONObject("payload")
                        phoneAppForeground = p?.optBoolean("appForeground", false) ?: false
                    } else {
                        val errObj = root.optJSONObject("error")
                        val code = errObj?.optString("code") ?: "UNKNOWN"
                        val msg = errObj?.optString("message") ?: "Phone returned error"
                        errorMsg = "Phone returned: $code"
                        errorDetail = msg
                    }
                } catch (e: Exception) {
                    errorMsg = "Malformed response"
                    errorDetail = e.message
                }
            } else {
                errorMsg = "Ping timed out"
                errorDetail = if (!capFound) {
                    "Phone node '$targetName' did not respond within 4s and capability '$PHONE_CAPABILITY' was not detected. Ensure both phone & watch APKs come from the same build/signing key."
                } else {
                    "Phone node '$targetName' did not respond within 4s."
                }
            }
        } else {
            errorMsg = "Phone unreachable"
            errorDetail = if (connectedList.isEmpty()) {
                "Bluetooth/Wearable link inactive. Watch entries stay safe locally."
            } else {
                "Connected nodes exist (${connectedList.size}) but phone service did not respond."
            }
        }

        val diag = WatchDiagnostics(
            playServicesAvailable = playAvailable,
            playServicesStatus = playStatus,
            playServicesStatusCode = playStatusCode,
            connectedNodes = connectedList,
            capabilityFound = capFound,
            capabilityNodeIds = capNodeIds,
            targetNodeId = targetId,
            targetNodeName = targetName,
            discoveryMethod = discoveryMethod,
            lastPingSent = pingSent,
            lastPingSuccess = pingSuccess,
            lastPingLatencyMs = pingLatency,
            phoneAppForeground = phoneAppForeground,
            lastErrorMessage = errorMsg,
            lastErrorDetail = errorDetail,
            timestamp = System.currentTimeMillis(),
            currentAppId = appContext.packageName
        )

        currentDiagnostics = diag
        diag
    }

    suspend fun checkConnectionStatus(): ConnectionState = withContext(Dispatchers.IO) {
        val diag = runDiagnostics()

        if (diag.targetNodeId == null || !diag.lastPingSuccess) {
            return@withContext ConnectionState.DISCONNECTED
        }

        if (diag.phoneAppForeground) {
            ConnectionState.READY
        } else {
            ConnectionState.PHONE_BACKGROUND_READY
        }
    }

    /**
     * Fetches the latest WatchConfig and raw payload JSON from the phone via MessageClient.
     * Works both when phone UI is open and when phone is backgrounded/closed (served from SQLite).
     */
    suspend fun fetchConfigsRaw(): Pair<WatchConfig, String>? = withContext(Dispatchers.IO) {
        val nodeId = getConnectedPhoneNode() ?: return@withContext null
        val requestId = "cfg_" + System.currentTimeMillis()

        val req = JSONObject().apply {
            put("protocolVersion", 1)
            put("messagePath", "/sankalpa/get_configs")
            put("clientRequestId", requestId)
        }

        val responseJson = sendAndWaitForResponse(nodeId, "/sankalpa/get_configs", requestId, req.toString(), timeoutMs = 6000)
        if (responseJson != null) {
            try {
                val root = JSONObject(responseJson)
                if (root.optString("status") == "success") {
                    val payloadObj = root.optJSONObject("payload") ?: return@withContext null
                    val payloadJson = payloadObj.toString()
                    val cfg = WatchConfig.fromJson(payloadJson, isFallback = false)
                    return@withContext Pair(cfg, payloadJson)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to parse config response", e)
            }
        }
        null
    }

    suspend fun fetchConfigs(): WatchConfig? = fetchConfigsRaw()?.first

    /**
     * Reads cached config pushed by the phone to Wearable DataClient (/sankalpa/config).
     */
    suspend fun pullConfigFromDataClient(): Pair<WatchConfig, String>? = withContext(Dispatchers.IO) {
        try {
            val buffer = dataClient.getDataItems(Uri.parse("wear://*/sankalpa/config")).await()
            try {
                for (i in 0 until buffer.count) {
                    val item = buffer[i]
                    val dataMap = DataMapItem.fromDataItem(item).dataMap
                    val configJson = dataMap.getString("configJson")
                    if (!configJson.isNullOrEmpty()) {
                        val cfg = WatchConfig.fromJson(configJson, isFallback = false)
                        return@withContext Pair(cfg, configJson)
                    }
                }
            } finally {
                buffer.release()
            }
        } catch (e: Exception) {
            Log.w(TAG, "pullConfigFromDataClient failed: ${e.message}")
        }
        null
    }

    /**
     * Reads latest ledger commit receipts & phone deletion tombstones via DataClient (/sankalpa/ledger_ack).
     */
    suspend fun pullLedgerAckFromDataClient(): JSONObject? = withContext(Dispatchers.IO) {
        try {
            val buffer = dataClient.getDataItems(Uri.parse("wear://*/sankalpa/ledger_ack")).await()
            try {
                for (i in 0 until buffer.count) {
                    val item = buffer[i]
                    val dataMap = DataMapItem.fromDataItem(item).dataMap
                    val ackJson = dataMap.getString("ackJson")
                    if (!ackJson.isNullOrEmpty()) {
                        return@withContext JSONObject(ackJson)
                    }
                }
            } finally {
                buffer.release()
            }
        } catch (e: Exception) {
            Log.w(TAG, "pullLedgerAckFromDataClient failed: ${e.message}")
        }
        null
    }

    /**
     * Submits a locally queued LocalWatchEntry to the phone using its exact recorded timestamp,
     * UUID clientRequestId, and UUID recordId.
     */
    suspend fun submitLocalEntry(entry: LocalWatchEntry): SubmissionResult = withContext(Dispatchers.IO) {
        val nodeId = getConnectedPhoneNode()
        if (nodeId == null) {
            return@withContext SubmissionResult(
                success = false,
                pointsAwarded = 0.0,
                resultingBalance = 0.0,
                transactionId = "",
                breakdown = "",
                isDuplicate = false,
                errorCode = "PHONE_UNREACHABLE",
                errorMessage = "Phone is disconnected. Queued safely on watch."
            )
        }

        val payload = JSONObject().apply {
            put("recordId", entry.recordId)
            put("category", entry.category)
            put("typeId", entry.typeId)
            put("configVersion", entry.configVersion)
            put("timestamp", entry.timestamp)

            if (entry.category == "punya") {
                if (entry.calculationMethod == "repetition") {
                    put("repetitions", entry.quantityValue.toInt().coerceAtLeast(1))
                } else if (entry.calculationMethod == "duration") {
                    put("durationMinutes", entry.quantityValue.toInt().coerceAtLeast(1))
                }
                if (!entry.intensity.isNullOrEmpty()) {
                    put("intensity", entry.intensity)
                }
            } else {
                put("quantity", entry.quantityValue)
            }
        }

        val envelope = JSONObject().apply {
            put("protocolVersion", 1)
            put("messagePath", "/sankalpa/create_entry")
            put("clientRequestId", entry.clientRequestId)
            put("payload", payload)
        }

        val responseJson = sendAndWaitForResponse(
            nodeId = nodeId,
            path = "/sankalpa/create_entry",
            requestId = entry.clientRequestId,
            jsonBody = envelope.toString(),
            timeoutMs = 8000
        )

        if (responseJson == null) {
            return@withContext SubmissionResult(
                success = false,
                pointsAwarded = 0.0,
                resultingBalance = 0.0,
                transactionId = "",
                breakdown = "",
                isDuplicate = false,
                errorCode = "TIMEOUT",
                errorMessage = "Phone did not reply in time. Will retry automatically."
            )
        }

        try {
            val root = JSONObject(responseJson)
            val status = root.optString("status")
            if (status == "success") {
                val p = root.optJSONObject("payload") ?: JSONObject()
                val stageStr = p.optString("syncStage", SyncStage.PHONE_LEDGER_COMMITTED.name)
                val stage = runCatching { SyncStage.valueOf(stageStr) }
                    .getOrDefault(SyncStage.PHONE_LEDGER_COMMITTED)

                return@withContext SubmissionResult(
                    success = true,
                    pointsAwarded = p.optDouble("pointsAwarded", 0.0),
                    resultingBalance = p.optDouble("resultingBalance", 0.0),
                    transactionId = p.optString("transactionId", ""),
                    breakdown = p.optString("breakdown", ""),
                    isDuplicate = p.optBoolean("isDuplicate", false),
                    persistedOnPhone = p.optBoolean("persistedOnPhone", true),
                    syncStage = stage,
                    deletedOnPhone = p.optBoolean("deletedOnPhone", false)
                )
            } else {
                val err = root.optJSONObject("error")
                val code = err?.optString("code") ?: "UNKNOWN_ERROR"
                val msg = err?.optString("message") ?: "Entry could not be saved."
                return@withContext SubmissionResult(
                    success = false,
                    pointsAwarded = 0.0,
                    resultingBalance = 0.0,
                    transactionId = "",
                    breakdown = "",
                    isDuplicate = false,
                    errorCode = code,
                    errorMessage = msg
                )
            }
        } catch (e: Exception) {
            return@withContext SubmissionResult(
                success = false,
                pointsAwarded = 0.0,
                resultingBalance = 0.0,
                transactionId = "",
                breakdown = "",
                isDuplicate = false,
                errorCode = "MALFORMED_RESPONSE",
                errorMessage = "Invalid response from phone: ${e.message}"
            )
        }
    }

    /**
     * Queries the phone's native inbox for the final commit/rejection/deletion status
     * of entries previously acknowledged as PHONE_INBOX_STORED.
     */
    suspend fun reconcileStatus(clientRequestIds: List<String>): JSONObject? = withContext(Dispatchers.IO) {
        if (clientRequestIds.isEmpty()) return@withContext null
        val nodeId = getConnectedPhoneNode() ?: return@withContext null
        val requestId = "rec_" + System.currentTimeMillis()
        val idArray = JSONArray().apply {
            clientRequestIds.forEach { put(it) }
        }
        val req = JSONObject().apply {
            put("protocolVersion", 1)
            put("messagePath", "/sankalpa/reconcile_status")
            put("clientRequestId", requestId)
            put("payload", JSONObject().apply {
                put("clientRequestIds", idArray)
            })
        }

        val resp = sendAndWaitForResponse(
            nodeId = nodeId,
            path = "/sankalpa/reconcile_status",
            requestId = requestId,
            jsonBody = req.toString(),
            timeoutMs = 6000
        ) ?: return@withContext null

        return@withContext try {
            val root = JSONObject(resp)
            if (root.optString("status") == "success") {
                root.optJSONObject("payload")
            } else {
                null
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error parsing reconcile_status response", e)
            null
        }
    }

    private suspend fun sendAndWaitForResponse(
        nodeId: String,
        path: String,
        requestId: String,
        jsonBody: String,
        timeoutMs: Long
    ): String? {
        val deferred = CompletableDeferred<String>()
        pendingResponses[requestId] = deferred

        return try {
            val bytes = jsonBody.toByteArray(StandardCharsets.UTF_8)
            messageClient.sendMessage(nodeId, path, bytes).await()
            withTimeoutOrNull(timeoutMs) {
                deferred.await()
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error in sendAndWaitForResponse on $path to $nodeId", e)
            null
        } finally {
            pendingResponses.remove(requestId)
        }
    }
}
