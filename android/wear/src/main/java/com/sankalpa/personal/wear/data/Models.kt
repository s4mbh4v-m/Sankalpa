package com.sankalpa.personal.wear.data

import org.json.JSONArray
import org.json.JSONObject

enum class ConnectionState {
    CHECKING,
    DISCONNECTED,       // No connected phone node reachable
    PHONE_INACTIVE,     // Phone connected via Bluetooth, but SANKALPA app is not open
    READY               // Phone connected and SANKALPA app is active in foreground
}

enum class EntryMode {
    PUNYA,
    PAPA
}

data class WatchTypeItem(
    val id: String,
    val name: String,
    val category: String,
    val iconName: String,
    val isPunya: Boolean,
    val calculationMethod: String = "duration", // duration, repetition, fixed, per_unit, per_quantity, per_interval, fixed_cost
    val unitName: String = "",
    val intervalStep: Int = 1,
    val pointsPerInterval: Double = 0.0,
    val fixedPoints: Double = 0.0,
    val allowDecimals: Boolean = false,
    val hasIntensityMultiplier: Boolean = false
) {
    companion object {
        fun fromPunyaJson(obj: JSONObject): WatchTypeItem {
            return WatchTypeItem(
                id = obj.optString("id", ""),
                name = obj.optString("name", "Activity"),
                category = obj.optString("category", "activity"),
                iconName = obj.optString("iconName", "Activity"),
                isPunya = true,
                calculationMethod = obj.optString("calculationMethod", "duration"),
                unitName = if (obj.optString("calculationMethod") == "repetition") "reps" else "min",
                intervalStep = if (obj.optString("calculationMethod") == "repetition") {
                    obj.optInt("repetitionIntervalCount", 10)
                } else {
                    obj.optInt("durationIntervalMinutes", 15)
                },
                pointsPerInterval = if (obj.optString("calculationMethod") == "repetition") {
                    obj.optDouble("pointsPerRepetitionInterval", 10.0)
                } else {
                    obj.optDouble("pointsPerDurationInterval", 30.0)
                },
                fixedPoints = obj.optDouble("fixedPoints", 0.0),
                hasIntensityMultiplier = obj.optBoolean("hasIntensityMultiplier", false)
            )
        }

        fun fromPapaJson(obj: JSONObject): WatchTypeItem {
            return WatchTypeItem(
                id = obj.optString("id", ""),
                name = obj.optString("name", "Consumption"),
                category = obj.optString("category", "consumption"),
                iconName = obj.optString("iconName", "Cigarette"),
                isPunya = false,
                calculationMethod = obj.optString("chargingMethod", "per_unit"),
                unitName = obj.optString("unitName", "unit"),
                intervalStep = if (obj.optString("chargingMethod") == "per_interval") {
                    obj.optInt("timeIntervalMinutes", 15)
                } else {
                    obj.optInt("quantityInterval", 1)
                },
                pointsPerInterval = obj.optDouble("pointsPerUnit", obj.optDouble("pointsPerQuantityInterval", 10.0)),
                fixedPoints = obj.optDouble("fixedCost", 0.0),
                allowDecimals = obj.optBoolean("allowDecimals", false)
            )
        }
    }
}

data class WatchConfig(
    val configVersion: String,
    val punyaTypes: List<WatchTypeItem>,
    val papaTypes: List<WatchTypeItem>
) {
    companion object {
        fun fromJson(jsonStr: String): WatchConfig {
            val root = JSONObject(jsonStr)
            val payload = root.optJSONObject("payload") ?: root
            val version = payload.optString("configVersion", "v1")

            val punyaList = mutableListOf<WatchTypeItem>()
            val punyaArr = payload.optJSONArray("punyaTypes") ?: JSONArray()
            for (i in 0 until punyaArr.length()) {
                val itemObj = punyaArr.optJSONObject(i)
                if (itemObj != null) {
                    punyaList.add(WatchTypeItem.fromPunyaJson(itemObj))
                }
            }

            val papaList = mutableListOf<WatchTypeItem>()
            val papaArr = payload.optJSONArray("papaTypes") ?: JSONArray()
            for (i in 0 until papaArr.length()) {
                val itemObj = papaArr.optJSONObject(i)
                if (itemObj != null) {
                    papaList.add(WatchTypeItem.fromPapaJson(itemObj))
                }
            }

            return WatchConfig(version, punyaList, papaList)
        }
    }
}

data class SubmissionResult(
    val success: Boolean,
    val pointsAwarded: Double,
    val resultingBalance: Double,
    val transactionId: String,
    val breakdown: String,
    val isDuplicate: Boolean,
    val errorCode: String? = null,
    val errorMessage: String? = null
)

data class NodeInfo(
    val id: String,
    val displayName: String,
    val isNearby: Boolean
)

data class WatchDiagnostics(
    val playServicesAvailable: Boolean = true,
    val playServicesStatus: String = "SUCCESS",
    val playServicesStatusCode: Int = 0,
    val connectedNodes: List<NodeInfo> = emptyList(),
    val capabilityFound: Boolean = false,
    val capabilityNodeIds: List<String> = emptyList(),
    val targetNodeId: String? = null,
    val targetNodeName: String? = null,
    val discoveryMethod: String = "NONE", // "CAPABILITY", "CONNECTED_NODES", "NONE"
    val lastPingSent: Boolean = false,
    val lastPingSuccess: Boolean = false,
    val lastPingLatencyMs: Long = -1,
    val lastErrorMessage: String? = null,
    val lastErrorDetail: String? = null,
    val timestamp: Long = System.currentTimeMillis(),
    val currentAppId: String = "com.sankalpa.personal"
)
