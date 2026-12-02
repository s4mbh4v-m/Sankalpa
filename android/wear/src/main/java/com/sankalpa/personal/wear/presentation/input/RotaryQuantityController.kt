package com.sankalpa.personal.wear.presentation.input

import com.sankalpa.personal.wear.data.WatchTypeItem
import kotlin.math.abs
import kotlin.math.round

data class QuantityValidationResult(
    val isValid: Boolean,
    val normalizedValue: Double = 0.0,
    val errorMessage: String? = null
)

object QuantityValidator {
    fun effectiveMin(item: WatchTypeItem): Double {
        val explicit = item.minQuantity
        if (explicit != null && explicit > 0.0) return explicit
        return if (item.allowDecimals) 0.1 else 1.0
    }

    fun effectiveMax(item: WatchTypeItem): Double = item.effectiveMaxQuantity()

    fun clamp(value: Double, item: WatchTypeItem): Double {
        val minVal = effectiveMin(item)
        val maxVal = effectiveMax(item)
        val bounded = value.coerceIn(minVal, maxVal)
        return if (item.allowDecimals) {
            round(bounded * 100.0) / 100.0
        } else {
            round(bounded)
        }
    }

    fun stepByOneUnit(currentValue: Double, deltaSign: Int, item: WatchTypeItem): Double {
        val step = when {
            deltaSign > 0 -> 1.0
            deltaSign < 0 -> -1.0
            else -> 0.0
        }
        val minVal = effectiveMin(item)
        val maxVal = effectiveMax(item)
        val rawNext = currentValue + step
        val bounded = when {
            rawNext < minVal -> minVal
            rawNext > maxVal -> maxVal
            else -> rawNext
        }
        return if (item.allowDecimals) {
            round(bounded * 100.0) / 100.0
        } else {
            round(bounded)
        }
    }

    fun validate(value: Double, item: WatchTypeItem): QuantityValidationResult {
        if (value.isNaN() || value.isInfinite()) {
            return QuantityValidationResult(false, errorMessage = "Invalid number")
        }
        if (value <= 0.0) {
            return QuantityValidationResult(false, errorMessage = "Must be > 0")
        }
        if (!item.allowDecimals && value % 1.0 != 0.0) {
            return QuantityValidationResult(false, errorMessage = "Whole number only")
        }
        val explicitMin = item.minQuantity
        if (explicitMin != null && value < explicitMin) {
            return QuantityValidationResult(false, errorMessage = "Min ${formatQuantity(explicitMin)}")
        }
        val maxVal = effectiveMax(item)
        if (value > maxVal) {
            return QuantityValidationResult(false, errorMessage = "Max ${formatQuantity(maxVal)}")
        }
        val normalized = if (item.allowDecimals) round(value * 100.0) / 100.0 else round(value)
        return QuantityValidationResult(true, normalizedValue = normalized)
    }

    fun parseAndValidate(rawText: String, item: WatchTypeItem): QuantityValidationResult {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) {
            return QuantityValidationResult(false, errorMessage = "Enter value")
        }
        if (trimmed == "." || trimmed.startsWith("-")) {
            return QuantityValidationResult(false, errorMessage = "Must be > 0")
        }
        if (!item.allowDecimals && trimmed.contains(".")) {
            return QuantityValidationResult(false, errorMessage = "Decimals disabled")
        }
        val parsed = trimmed.toDoubleOrNull()
            ?: return QuantityValidationResult(false, errorMessage = "Invalid number")
        return validate(parsed, item)
    }

    fun formatQuantity(value: Double): String {
        val rounded = round(value * 100.0) / 100.0
        return if (rounded % 1.0 == 0.0) {
            rounded.toLong().toString()
        } else {
            rounded.toString().trimEnd('0').trimEnd('.')
        }
    }
}

/**
 * Pure Kotlin rotary bezel controller for Wear OS quantity input.
 * - Clockwise rotation (verticalScrollPixels > 0) ALWAYS increases quantity.
 * - Anticlockwise rotation (verticalScrollPixels < 0) ALWAYS decreases quantity.
 * - Slow/deliberate turns change by exactly 1 unit per detent (never intervalStep).
 * - Fast/sustained spins accelerate smoothly so large targets (e.g. 5,000+ metres)
 *   are quick to reach, and immediately drop back to 1-unit precision on slow-down or reversal.
 */
class RotaryQuantityController(
    private val detentThresholdPx: Float = 36f
) {
    private var accumulatedPixels: Float = 0f
    private var lastEventTimeMs: Long = 0L
    private var lastDirection: Int = 0
    private var fastStreak: Int = 0

    fun reset() {
        accumulatedPixels = 0f
        lastEventTimeMs = 0L
        lastDirection = 0
        fastStreak = 0
    }

    fun onRotaryScroll(
        verticalScrollPixels: Float,
        uptimeMillis: Long,
        currentValue: Double,
        item: WatchTypeItem
    ): Double? {
        if (verticalScrollPixels == 0f || item.isFixedMethod()) {
            return null
        }

        val direction = if (verticalScrollPixels > 0f) 1 else -1
        val isDirectionReversal = lastDirection != 0 && direction != lastDirection

        // Reset momentum & residual pixels cleanly when reversing direction
        if (isDirectionReversal) {
            accumulatedPixels = 0f
            fastStreak = 0
        }

        val dtMs = if (lastEventTimeMs > 0L && uptimeMillis >= lastEventTimeMs) {
            uptimeMillis - lastEventTimeMs
        } else {
            1_000L
        }

        // Reset momentum after a brief pause (> 280ms)
        if (dtMs > 280L) {
            accumulatedPixels = 0f
            fastStreak = 0
        }

        lastDirection = direction
        lastEventTimeMs = uptimeMillis
        accumulatedPixels += verticalScrollPixels

        var detents = 0
        while (abs(accumulatedPixels) >= detentThresholdPx) {
            accumulatedPixels -= direction * detentThresholdPx
            detents++
        }

        if (detents == 0) {
            return null
        }

        // On slow/deliberate turns (>= 140ms) or immediate direction reversals, a single
        // hardware bezel click on Galaxy Watch can emit 64–128px; clamp to strictly 1 unit
        // and discard excess residual pixels so slow turning is ALWAYS 1 unit per detent.
        if (dtMs >= 140L || isDirectionReversal) {
            accumulatedPixels = 0f
            fastStreak = 0
            val nextValue = QuantityValidator.clamp(currentValue + direction.toDouble(), item)
            return if (nextValue != currentValue) nextValue else currentValue
        }

        val maxQty = QuantityValidator.effectiveMax(item)
        val unitStepPerDetent = computeAdaptiveStep(dtMs, detents, maxQty)

        val delta = direction * detents * unitStepPerDetent
        val nextValue = QuantityValidator.clamp(currentValue + delta, item)
        return if (nextValue != currentValue) nextValue else currentValue
    }

    private fun computeAdaptiveStep(dtMs: Long, detentsInBurst: Int, maxQty: Double): Double {
        // Slow turn (>= 140ms between events) ALWAYS gives crisp 1-unit precision
        if (dtMs >= 140L && detentsInBurst == 1) {
            fastStreak = 0
            return 1.0
        }

        fastStreak = (fastStreak + detentsInBurst).coerceAtMost(24)

        return when {
            // Very fast sustained spin -> large jump so 5,000+ values are effortless
            (dtMs < 35L || detentsInBurst >= 3) && fastStreak >= 5 -> when {
                maxQty >= 1000.0 -> 100.0
                maxQty >= 200.0 -> 25.0
                else -> 5.0
            }
            // Fast spin -> medium-high step
            (dtMs < 65L || detentsInBurst >= 2) && fastStreak >= 2 -> when {
                maxQty >= 1000.0 -> 25.0
                maxQty >= 200.0 -> 10.0
                maxQty > 30.0 -> 5.0
                else -> 2.0
            }
            // Moderate turn -> gentle step-up only after consecutive turns
            dtMs < 140L && fastStreak >= 2 -> if (maxQty > 30.0) 5.0 else 2.0
            else -> 1.0
        }
    }
}
