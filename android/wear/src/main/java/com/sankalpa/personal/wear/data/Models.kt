package com.sankalpa.personal.wear.data

import org.json.JSONArray
import org.json.JSONObject

enum class ConnectionState {
    CHECKING,
    DISCONNECTED,           // No connected phone node reachable
    PHONE_BACKGROUND_READY, // Phone connected via Bluetooth & background listener ready (UI may be closed)
    READY                   // Phone connected and SANKALPA UI active in foreground
}

enum class EntryMode {
    PUNYA,
    PAPA
}

enum class SyncStatus {
    PENDING,
    SYNCED,
    REJECTED
}

enum class SyncStage {
    WATCH_LOCAL,
    PHONE_INBOX_STORED,
    PHONE_LEDGER_COMMITTED
}

data class WatchTypeItem(
    val id: String,
    val name: String,
    val category: String,
    val iconName: String,
    val isPunya: Boolean,
    val calculationMethod: String = "duration", // duration, repetition, fixed, per_unit, per_quantity, per_interval, fixed_cost
    val unitName: String = "min",
    val intervalStep: Int = 1,
    val pointsPerInterval: Double = 0.0,
    val fixedPoints: Double = 0.0,
    val allowDecimals: Boolean = false,
    val hasIntensityMultiplier: Boolean = false,
    val roundingRule: String = "proportional",
    val minQuantity: Double? = null,
    val maxQuantity: Double? = null
) {
    fun isFixedMethod(): Boolean =
        calculationMethod == "fixed" || calculationMethod == "fixed_cost"

    fun defaultInitialQuantity(): Double = when (calculationMethod) {
        "duration", "per_interval" -> 30.0
        "repetition" -> 20.0
        "fixed", "fixed_cost" -> 1.0
        else -> 1.0
    }

    fun effectiveMaxQuantity(): Double {
        if (maxQuantity != null && maxQuantity > 0.0) return maxQuantity
        return when (calculationMethod) {
            "duration" -> 1440.0
            else -> 100000.0
        }
    }

    companion object {
        fun fromPunyaJson(obj: JSONObject): WatchTypeItem {
            val method = obj.optString("calculationMethod", "duration")
            val explicitUnit = obj.optString("unitName", "")
            val resolvedUnit = when {
                explicitUnit.isNotEmpty() -> explicitUnit
                method == "repetition" -> "reps"
                method == "fixed" -> "event"
                else -> "min"
            }
            val rounding = if (method == "repetition") {
                obj.optString("repetitionRounding", "proportional")
            } else {
                obj.optString("durationRounding", "proportional")
            }
            return WatchTypeItem(
                id = obj.optString("id", ""),
                name = obj.optString("name", "Activity"),
                category = obj.optString("category", "activity"),
                iconName = obj.optString("iconName", "Activity"),
                isPunya = true,
                calculationMethod = method,
                unitName = resolvedUnit,
                intervalStep = if (method == "repetition") {
                    obj.optInt("repetitionIntervalCount", 10)
                } else {
                    obj.optInt("durationIntervalMinutes", 15)
                },
                pointsPerInterval = if (method == "repetition") {
                    obj.optDouble("pointsPerRepetitionInterval", 10.0)
                } else {
                    obj.optDouble("pointsPerDurationInterval", 30.0)
                },
                fixedPoints = obj.optDouble("fixedPoints", 0.0),
                allowDecimals = false,
                hasIntensityMultiplier = obj.optBoolean("hasIntensityMultiplier", false),
                roundingRule = rounding,
                maxQuantity = if (method == "duration") 1440.0 else null
            )
        }

        fun fromPapaJson(obj: JSONObject): WatchTypeItem {
            val method = obj.optString("chargingMethod", "per_unit")
            val interval = when (method) {
                "per_interval" -> obj.optInt("timeIntervalMinutes", 30)
                "per_quantity" -> obj.optInt("quantityInterval", 1)
                else -> 1
            }
            val pts = when (method) {
                "per_interval" -> obj.optDouble("pointsPerTimeInterval", 5.0)
                "per_quantity" -> obj.optDouble("pointsPerQuantityInterval", 10.0)
                else -> obj.optDouble("pointsPerUnit", 10.0)
            }
            val minQ = if (obj.has("minQuantity") && !obj.isNull("minQuantity")) {
                obj.optDouble("minQuantity")
            } else null
            val maxQ = if (obj.has("maxQuantity") && !obj.isNull("maxQuantity")) {
                obj.optDouble("maxQuantity")
            } else null

            return WatchTypeItem(
                id = obj.optString("id", ""),
                name = obj.optString("name", "Consumption"),
                category = obj.optString("category", "consumption"),
                iconName = obj.optString("iconName", "Cigarette"),
                isPunya = false,
                calculationMethod = method,
                unitName = obj.optString("unitName", "unit"),
                intervalStep = interval,
                pointsPerInterval = pts,
                fixedPoints = obj.optDouble("fixedCost", 0.0),
                allowDecimals = obj.optBoolean("allowDecimals", false),
                hasIntensityMultiplier = false,
                roundingRule = obj.optString("intervalRounding", "proportional"),
                minQuantity = minQ,
                maxQuantity = maxQ
            )
        }
    }
}

data class WatchConfig(
    val configVersion: String,
    val punyaTypes: List<WatchTypeItem>,
    val papaTypes: List<WatchTypeItem>,
    val intensityMultipliers: Map<String, Double> = mapOf(
        "low" to 0.8,
        "moderate" to 1.0,
        "high" to 1.3,
        "vigorous" to 1.6
    ),
    val durationBonusThresholdMinutes: Int = 45,
    val durationBonusPoints: Double = 10.0,
    val isFallbackDefault: Boolean = false
) {
    fun findItem(isPunya: Boolean, typeId: String): WatchTypeItem? {
        val list = if (isPunya) punyaTypes else papaTypes
        return list.firstOrNull { it.id == typeId }
    }

    companion object {
        fun fromJson(jsonStr: String, isFallback: Boolean = false): WatchConfig {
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

            val multMap = mutableMapOf(
                "low" to 0.8,
                "moderate" to 1.0,
                "high" to 1.3,
                "vigorous" to 1.6
            )
            val multObj = payload.optJSONObject("intensityMultipliers")
            if (multObj != null) {
                for (key in listOf("low", "moderate", "high", "vigorous")) {
                    if (multObj.has(key)) {
                        multMap[key] = multObj.optDouble(key, multMap[key] ?: 1.0)
                    }
                }
            }

            val bonusObj = payload.optJSONObject("bonusRules")
            val bonusThreshold = bonusObj?.optInt("durationBonusThresholdMinutes", 45) ?: 45
            val bonusPts = bonusObj?.optDouble("durationBonusPoints", 10.0) ?: 10.0

            return WatchConfig(
                configVersion = version,
                punyaTypes = punyaList,
                papaTypes = papaList,
                intensityMultipliers = multMap,
                durationBonusThresholdMinutes = bonusThreshold,
                durationBonusPoints = bonusPts,
                isFallbackDefault = isFallback
            )
        }

        fun defaultFallback(): WatchConfig {
            val fallbackJson = """
                {
                  "configVersion": "offline_default",
                  "punyaTypes": [
                    {"id":"running","name":"Running","category":"cardio","iconName":"Activity","calculationMethod":"duration","durationIntervalMinutes":15,"pointsPerDurationInterval":30,"durationRounding":"proportional","hasIntensityMultiplier":true},
                    {"id":"walking","name":"Brisk Walking","category":"cardio","iconName":"Footprints","calculationMethod":"duration","durationIntervalMinutes":30,"pointsPerDurationInterval":30,"durationRounding":"proportional","hasIntensityMultiplier":false},
                    {"id":"cycling","name":"Cycling","category":"cardio","iconName":"Bike","calculationMethod":"duration","durationIntervalMinutes":30,"pointsPerDurationInterval":45,"durationRounding":"proportional","hasIntensityMultiplier":true},
                    {"id":"pushups","name":"Push-ups","category":"strength","iconName":"Dumbbell","calculationMethod":"repetition","repetitionIntervalCount":20,"pointsPerRepetitionInterval":10,"repetitionRounding":"proportional"},
                    {"id":"squats","name":"Bodyweight Squats","category":"strength","iconName":"Flame","calculationMethod":"repetition","repetitionIntervalCount":25,"pointsPerRepetitionInterval":15,"repetitionRounding":"proportional"},
                    {"id":"swimming","name":"Swimming","category":"cardio","iconName":"Waves","calculationMethod":"duration","durationIntervalMinutes":15,"pointsPerDurationInterval":33,"durationRounding":"proportional","hasIntensityMultiplier":true},
                    {"id":"yoga","name":"Yoga & Mobility","category":"flexibility","iconName":"Sparkles","calculationMethod":"duration","durationIntervalMinutes":20,"pointsPerDurationInterval":24,"durationRounding":"proportional","hasIntensityMultiplier":false},
                    {"id":"meditation","name":"Daily Meditation","category":"mindfulness","iconName":"Heart","calculationMethod":"fixed","fixedPoints":15},
                    {"id":"coldplunge","name":"Cold Plunge / Shower","category":"mindfulness","iconName":"Zap","calculationMethod":"fixed","fixedPoints":20}
                  ],
                  "papaTypes": [
                    {"id":"cigarette","name":"Cigarettes","category":"smoking","iconName":"Cigarette","unitName":"cigarette","chargingMethod":"per_unit","pointsPerUnit":10,"allowDecimals":true,"maxQuantity":100},
                    {"id":"alcohol","name":"Alcoholic Drink","category":"alcohol","iconName":"Wine","unitName":"drink","chargingMethod":"per_unit","pointsPerUnit":15,"allowDecimals":true,"maxQuantity":20},
                    {"id":"gaming","name":"Video Gaming","category":"digital","iconName":"Gamepad2","unitName":"minute","chargingMethod":"per_interval","timeIntervalMinutes":30,"pointsPerTimeInterval":5,"intervalRounding":"proportional","allowDecimals":true},
                    {"id":"takeaway","name":"Takeaway / Fast Food","category":"food","iconName":"ShoppingBag","unitName":"order","chargingMethod":"fixed_cost","fixedCost":20,"allowDecimals":true,"maxQuantity":5}
                  ],
                  "intensityMultipliers": {"low":0.8,"moderate":1.0,"high":1.3,"vigorous":1.6},
                  "bonusRules": {"durationBonusThresholdMinutes":45,"durationBonusPoints":10}
                }
            """.trimIndent()
            return fromJson(fallbackJson, isFallback = true)
        }
    }
}

data class LocalWatchEntry(
    val clientRequestId: String,
    val recordId: String,
    val category: String, // "punya" or "papa"
    val typeId: String,
    val typeName: String,
    val calculationMethod: String,
    val unitName: String,
    val quantityValue: Double,
    val intensity: String?,
    val configVersion: String,
    val timestamp: String,
    val createdAt: String,
    val updatedAt: String,
    val syncStatus: SyncStatus,
    val syncStage: SyncStage,
    val estimatedKarma: Double,
    val authoritativeKarma: Double? = null,
    val phoneTransactionId: String? = null,
    val breakdown: String = "",
    val isDeletedOnPhone: Boolean = false,
    val retryCount: Int = 0,
    val lastAttemptAt: String? = null,
    val lastError: String? = null
) {
    fun displayKarma(): Double = authoritativeKarma ?: estimatedKarma

    fun formattedQuantity(): String {
        return if (quantityValue % 1.0 == 0.0) {
            quantityValue.toLong().toString()
        } else {
            val rounded = kotlin.math.round(quantityValue * 100.0) / 100.0
            rounded.toString().trimEnd('0').trimEnd('.')
        }
    }
}

data class WatchSyncLog(
    val id: Long,
    val timestamp: String,
    val level: String,
    val message: String
)

data class SubmissionResult(
    val success: Boolean,
    val pointsAwarded: Double,
    val resultingBalance: Double,
    val transactionId: String,
    val breakdown: String,
    val isDuplicate: Boolean,
    val persistedOnPhone: Boolean = false,
    val syncStage: SyncStage = SyncStage.PHONE_LEDGER_COMMITTED,
    val deletedOnPhone: Boolean = false,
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
    val phoneAppForeground: Boolean = false,
    val pendingWatchCount: Int = 0,
    val lastSyncAt: String? = null,
    val lastErrorMessage: String? = null,
    val lastErrorDetail: String? = null,
    val timestamp: Long = System.currentTimeMillis(),
    val currentAppId: String = "com.sankalpa.personal"
)
