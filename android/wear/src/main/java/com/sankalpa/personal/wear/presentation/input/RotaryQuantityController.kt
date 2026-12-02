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

        if (abs(accumulatedPixels) < detentThresholdPx) {
            return null
        }

        // Treat each physical/haptic rotary click (>= threshold in one event) as a single discrete tick
        // so large Samsung Watch pixel impulses (e.g. 64–128px) never multiply step * 3 in one tick.
        if (abs(verticalScrollPixels) >= detentThresholdPx) {
            accumulatedPixels = 0f
        } else {
            accumulatedPixels -= direction * detentThresholdPx
        }

        // Slow/deliberate turns (>= 150ms) or direction reversals always give crisp 1-unit precision.
        if (dtMs >= 150L || isDirectionReversal) {
            accumulatedPixels = 0f
            fastStreak = 0
            val nextValue = QuantityValidator.clamp(currentValue + direction.toDouble(), item)
            return if (nextValue != currentValue) nextValue else currentValue
        }

        val maxQty = QuantityValidator.effectiveMax(item)
        val unitStep = computeAdaptiveStep(dtMs, maxQty)

        val nextValue = QuantityValidator.clamp(currentValue + (direction * unitStep), item)
        return if (nextValue != currentValue) nextValue else currentValue
    }

    /**
     * Gradual progressive acceleration curve:
     *  - Slow (>= 150ms): 1 unit
     *  - Moderate (85..149ms): 1 -> 2 -> 5 -> 10 (caps at 10)
     *  - Faster (50..84ms): 1 -> 2 -> 5 -> 10 -> 25
     *  - Very fast (33..49ms): 1 -> 2 -> 5 -> 10 -> 25 -> 50
     *  - Extremely fast (<= 32ms sustained >= 12 ticks, maxQty >= 2000): reaches 100 gradually
     */
    private fun computeAdaptiveStep(dtMs: Long, maxQty: Double): Double {
        if (dtMs >= 150L) {
            fastStreak = 0
            return 1.0
        }

        fastStreak = (fastStreak + 1).coerceAtMost(40)

        val uncappedStep = when {
            dtMs <= 32L -> when {
                fastStreak >= 12 -> 100.0
                fastStreak >= 9 -> 50.0
                fastStreak >= 7 -> 25.0
                fastStreak >= 4 -> 10.0
                fastStreak >= 3 -> 5.0
                fastStreak >= 2 -> 2.0
                else -> 1.0
            }
            dtMs < 50L -> when {
                fastStreak >= 10 -> 50.0
                fastStreak >= 7 -> 25.0
                fastStreak >= 4 -> 10.0
                fastStreak >= 3 -> 5.0
                fastStreak >= 2 -> 2.0
                else -> 1.0
            }
            dtMs < 85L -> when {
                fastStreak >= 8 -> 25.0
                fastStreak >= 4 -> 10.0
                fastStreak >= 3 -> 5.0
                fastStreak >= 2 -> 2.0
                else -> 1.0
            }
            else -> when {
                fastStreak >= 6 -> 10.0
                fastStreak >= 4 -> 5.0
                fastStreak >= 2 -> 2.0
                else -> 1.0
            }
        }

        val maxStepForItem = when {
            maxQty >= 2000.0 -> 100.0
            maxQty >= 500.0 -> 50.0
            maxQty >= 200.0 -> 10.0
            maxQty > 30.0 -> 5.0
            else -> 2.0
        }

        return minOf(uncappedStep, maxStepForItem)
    }
}
