package com.sankalpa.personal.wear.data

import android.content.Context
import android.util.Log
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap

class WearDataLayerClient(private val context: Context) {
    private val TAG = "WearDataLayerClient"
    private val messageClient: MessageClient = Wearable.getMessageClient(context)
    private val nodeClient = Wearable.getNodeClient(context)
    private val capabilityClient: CapabilityClient = Wearable.getCapabilityClient(context)

    companion object {
        const val PHONE_CAPABILITY = "sankalpa_phone_service"
        private const val STATIC_TAG = "WearDataLayerClient"

        // Map of clientRequestId -> CompletableDeferred for awaiting asynchronous message responses
        private val pendingResponses = ConcurrentHashMap<String, CompletableDeferred<String>>()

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

    // Live diagnostics state
    var currentDiagnostics = WatchDiagnostics()
        private set

    private val messageListener = MessageClient.OnMessageReceivedListener { event: MessageEvent ->
        val rawData = event.data ?: return@OnMessageReceivedListener
        dispatchIncomingMessage(event.path, rawData)
    }

    init {
        try {
            messageClient.addListener(messageListener)
                .addOnSuccessListener { Log.d(TAG, "Message listener registered successfully") }
                .addOnFailureListener { Log.e(TAG, "Failed to register message listener", it) }
        } catch (e: Exception) {
            Log.e(TAG, "Exception registering message listener", e)
        }
    }

    fun release() {
        try {
            messageClient.removeListener(messageListener)
        } catch (e: Exception) {
            Log.e(TAG, "Error removing message listener", e)
        }
    }

    /**
     * Resolves the primary connected phone node using CapabilityClient first,
     * falling back to NodeClient.connectedNodes.
     */
    suspend fun getConnectedPhoneNode(): String? = withContext(Dispatchers.IO) {
        val (nodeId, _) = resolveTargetNode()
        nodeId
    }

    /**
     * Internal resolver returning (NodeId?, DiscoveryMethod).
     */
    private suspend fun resolveTargetNode(): Pair<String?, String> {
        // 1. Check capabilityClient for the authoritative phone service
        try {
            val capabilityInfo = capabilityClient.getCapability(
                PHONE_CAPABILITY,
                CapabilityClient.FILTER_REACHABLE
            ).await()

            val capNode = capabilityInfo.nodes.firstOrNull { it.isNearby }
                ?: capabilityInfo.nodes.firstOrNull()

            if (capNode != null) {
                Log.i(TAG, "Resolved phone node via capability '$PHONE_CAPABILITY': ${capNode.displayName} (${capNode.id})")
                return Pair(capNode.id, "CAPABILITY")
            }
        } catch (e: Exception) {
            Log.w(TAG, "Capability query for '$PHONE_CAPABILITY' failed: ${e.message}")
        }

        // 2. Fall back to connectedNodes
        return try {
            val nodes = nodeClient.connectedNodes.await()
            val primary = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull()
            if (primary != null) {
                Log.i(TAG, "Resolved phone node via connectedNodes fallback: ${primary.displayName} (${primary.id})")
                Pair(primary.id, "CONNECTED_NODES")
            } else {
                Log.w(TAG, "No connected nodes returned by nodeClient")
                Pair(null, "NONE")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error querying connected nodes", e)
            Pair(null, "ERROR: " + e.message)
        }
    }

    /**
     * Runs full diagnostics across Play Services, connected nodes, capabilities, and ping.
     */
    suspend fun runDiagnostics(): WatchDiagnostics = withContext(Dispatchers.IO) {
        val startTime = System.currentTimeMillis()
        var playStatus = "SUCCESS"
        var playStatusCode = ConnectionResult.SUCCESS
        var playAvailable = true

        try {
            val gApi = GoogleApiAvailability.getInstance()
            playStatusCode = gApi.isGooglePlayServicesAvailable(context)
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

        // Query connected nodes
        val connectedList = mutableListOf<NodeInfo>()
        try {
            val nodes = nodeClient.connectedNodes.await()
            for (n in nodes) {
                connectedList.add(NodeInfo(id = n.id, displayName = n.displayName, isNearby = n.isNearby))
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error fetching connectedNodes in diagnostics", e)
        }

        // Query capability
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

        // Run ping if target found
        var pingSent = false
        var pingSuccess = false
        var pingLatency: Long = -1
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
                errorDetail = "No response from node '$targetName' after 4000ms. Is SANKALPA open on phone?"
            }
        } else {
            errorMsg = "No phone node found"
            errorDetail = if (connectedList.isEmpty()) {
                "0 Bluetooth nodes connected. Verify Galaxy Wearable app shows watch connected."
            } else {
                "Connected nodes exist (${connectedList.size}) but none matched phone criteria."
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
            lastErrorMessage = errorMsg,
            lastErrorDetail = errorDetail,
            timestamp = System.currentTimeMillis(),
            currentAppId = context.packageName
        )

        currentDiagnostics = diag
        diag
    }

    /**
     * Live connection check distinguishing:
     * - DISCONNECTED: No Bluetooth/network connected node or API unreachable
     * - PHONE_INACTIVE: Phone connected, but SANKALPA app is not active in foreground
     * - READY: Phone connected and SANKALPA is active
     */
    suspend fun checkConnectionStatus(): ConnectionState = withContext(Dispatchers.IO) {
        val diag = runDiagnostics()

        if (diag.targetNodeId == null) {
            return@withContext ConnectionState.DISCONNECTED
        }

        if (diag.lastPingSuccess) {
            return@withContext ConnectionState.READY
        }

        if (diag.lastErrorMessage?.contains("PHONE_APP_NOT_ACTIVE") == true ||
            diag.lastErrorDetail?.contains("not open") == true) {
            return@withContext ConnectionState.PHONE_INACTIVE
        }

        ConnectionState.DISCONNECTED
    }

    /**
     * Fetches enabled types and configuration from phone.
     */
    suspend fun fetchConfigs(): WatchConfig? = withContext(Dispatchers.IO) {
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
                return@withContext WatchConfig.fromJson(responseJson)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to parse config response", e)
            }
        }
        null
    }

    /**
     * Submits an entry to the phone using the authoritative protocol.
     * Retries preserve the exact same clientRequestId.
     */
    suspend fun submitEntry(
        clientRequestId: String,
        item: WatchTypeItem,
        value: Int,
        configVersion: String
    ): SubmissionResult = withContext(Dispatchers.IO) {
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
                errorMessage = currentDiagnostics.lastErrorDetail ?: "Phone is disconnected."
            )
        }

        val payload = JSONObject().apply {
            put("category", if (item.isPunya) "punya" else "papa")
            put("typeId", item.id)
            put("configVersion", configVersion)
            put("timestamp", java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date()))

            if (item.isPunya) {
                if (item.calculationMethod == "repetition") {
                    put("repetitions", value)
                } else if (item.calculationMethod == "duration") {
                    put("durationMinutes", value)
                }
            } else {
                put("quantity", value)
            }
        }

        val envelope = JSONObject().apply {
            put("protocolVersion", 1)
            put("messagePath", "/sankalpa/create_entry")
            put("clientRequestId", clientRequestId)
            put("payload", payload)
        }

        val responseJson = sendAndWaitForResponse(nodeId, "/sankalpa/create_entry", clientRequestId, envelope.toString(), timeoutMs = 8000)
        if (responseJson == null) {
            return@withContext SubmissionResult(
                success = false,
                pointsAwarded = 0.0,
                resultingBalance = 0.0,
                transactionId = "",
                breakdown = "",
                isDuplicate = false,
                errorCode = "TIMEOUT",
                errorMessage = "Request timed out waiting for phone. Is SANKALPA foregrounded?"
            )
        }

        try {
            val root = JSONObject(responseJson)
            val status = root.optString("status")

            if (status == "success") {
                val p = root.optJSONObject("payload") ?: JSONObject()
                return@withContext SubmissionResult(
                    success = true,
                    pointsAwarded = p.optDouble("pointsAwarded", 0.0),
                    resultingBalance = p.optDouble("resultingBalance", 0.0),
                    transactionId = p.optString("transactionId", ""),
                    breakdown = p.optString("breakdown", ""),
                    isDuplicate = p.optBoolean("isDuplicate", false)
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
                errorMessage = "Invalid response received from phone: ${e.message}"
            )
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
