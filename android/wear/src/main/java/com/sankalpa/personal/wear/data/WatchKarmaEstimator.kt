package com.sankalpa.personal.wear.data

import kotlin.math.floor
import kotlin.math.round

/**
 * Pure Kotlin Karma preview estimator mirroring phone pointsEngine rules.
 * Used strictly for local offline watch preview & outbox display; the phone's
 * TypeScript pointsEngine remains the authoritative scoring engine on ledger commit.
 */
object WatchKarmaEstimator {
    private fun applyRounding(value: Double, rule: String): Double {
        return when (rule) {
            "round_down" -> floor(value)
            "round_nearest" -> round(value)
            else -> value
        }
    }

    fun estimateKarma(
        item: WatchTypeItem,
        quantity: Double,
        config: WatchConfig,
        intensity: String? = "moderate"
    ): Double {
        if (item.isPunya) {
            return when (item.calculationMethod) {
                "fixed" -> item.fixedPoints
                "repetition" -> {
                    if (quantity <= 0.0) return 0.0
                    val interval = item.intervalStep.coerceAtLeast(1).toDouble()
                    val eff = applyRounding(quantity / interval, item.roundingRule)
                    round(eff * item.pointsPerInterval * 10.0) / 10.0
                }
                else -> {
                    if (quantity <= 0.0) return 0.0
                    val interval = item.intervalStep.coerceAtLeast(1).toDouble()
                    val eff = applyRounding(quantity / interval, item.roundingRule)
                    val mult = if (item.hasIntensityMultiplier && intensity != null) {
                        config.intensityMultipliers[intensity] ?: 1.0
                    } else {
                        1.0
                    }
                    val base = round(eff * item.pointsPerInterval * mult * 10.0) / 10.0
                    val bonus = if (
                        config.durationBonusThresholdMinutes > 0 &&
                        quantity >= config.durationBonusThresholdMinutes
                    ) {
                        config.durationBonusPoints
                    } else {
                        0.0
                    }
                    round((base + bonus) * 10.0) / 10.0
                }
            }
        } else {
            if (quantity <= 0.0) return 0.0
            val cost = when (item.calculationMethod) {
                "fixed_cost" -> round(item.fixedPoints * 100.0) / 100.0
                "per_unit" -> round(quantity * item.pointsPerInterval * 100.0) / 100.0
                else -> {
                    val interval = item.intervalStep.coerceAtLeast(1).toDouble()
                    val eff = applyRounding(quantity / interval, item.roundingRule)
                    round(eff * item.pointsPerInterval * 100.0) / 100.0
                }
            }
            return -cost
        }
    }
}
