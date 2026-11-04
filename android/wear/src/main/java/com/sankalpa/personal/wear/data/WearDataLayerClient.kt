package com.sankalpa.personal.wear.data

import android.content.Context
import android.util.Log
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

    // Map of clientRequestId -> CompletableDeferred for awaiting asynchronous message responses
    private val pendingResponses = ConcurrentHashMap<String, CompletableDeferred<String>>()

    private val messageListener = MessageClient.OnMessageReceivedListener { event: MessageEvent ->
        val path = event.path
        val rawData = event.data
        if (rawData == null) return@OnMessageReceivedListener

        val jsonStr = String(rawData, StandardCharsets.UTF_8)
        Log.d(TAG, "Watch received response on path $path: $jsonStr")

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
            Log.e(TAG, "Error handling incoming watch message", e)
        }
    }

    init {
        messageClient.addListener(messageListener)
    }

    fun release() {
        messageClient.removeListener(messageListener)
    }

    /**
     * Resolves the primary connected phone node.
     */
    suspend fun getConnectedPhoneNode(): String? = withContext(Dispatchers.IO) {
        try {
            val nodes = nodeClient.connectedNodes.await()
            val primary = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull()
            primary?.id
        } catch (e: Exception) {
            Log.e(TAG, "Error querying connected nodes", e)
            null
        }
    }

    /**
     * Live connection check distinguishing:
     * - DISCONNECTED: No Bluetooth/network connected node
     * - PHONE_INACTIVE: Phone connected, but SANKALPA app is not active in foreground
     * - READY: Phone connected and SANKALPA is active
     */
    suspend fun checkConnectionStatus(): ConnectionState = withContext(Dispatchers.IO) {
        val nodeId = getConnectedPhoneNode()
        if (nodeId == null) {
            return@withContext ConnectionState.DISCONNECTED
        }

        val requestId = "ping_" + System.currentTimeMillis()
        val pingReq = JSONObject().apply {
            put("protocolVersion", 1)
            put("messagePath", "/sankalpa/ping")
            put("clientRequestId", requestId)
        }

        val responseJson = sendAndWaitForResponse(nodeId, "/sankalpa/ping", requestId, pingReq.toString(), timeoutMs = 4000)
        if (responseJson == null) {
            return@withContext ConnectionState.DISCONNECTED
        }

        try {
            val obj = JSONObject(responseJson)
            val status = obj.optString("status")
            if (status == "success") {
                return@withContext ConnectionState.READY
            }

            val errorObj = obj.optJSONObject("error")
            val code = errorObj?.optString("code")
            if (code == "PHONE_APP_NOT_ACTIVE") {
                return@withContext ConnectionState.PHONE_INACTIVE
            }

            ConnectionState.DISCONNECTED
        } catch (e: Exception) {
            ConnectionState.DISCONNECTED
        }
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
                errorMessage = "Phone is disconnected."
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
                errorMessage = "Request timed out waiting for phone."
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
                errorMessage = "Invalid response received from phone."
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
            Log.e(TAG, "Error in sendAndWaitForResponse on $path", e)
            null
        } finally {
            pendingResponses.remove(requestId)
        }
    }
}
