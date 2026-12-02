package com.sankalpa.personal.wear

import com.sankalpa.personal.wear.data.WatchConfig
import com.sankalpa.personal.wear.data.WatchKarmaEstimator
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.input.DirectionalEdgeGlowStateMachine
import com.sankalpa.personal.wear.presentation.input.EdgeGlowDirection
import com.sankalpa.personal.wear.presentation.input.EdgeGlowVisualSpec
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.input.RotaryQuantityController
import com.sankalpa.personal.wear.presentation.theme.CrimsonBright
import com.sankalpa.personal.wear.presentation.theme.CrimsonEmber
import com.sankalpa.personal.wear.presentation.theme.GoldBright
import com.sankalpa.personal.wear.presentation.theme.GoldPrimary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RotaryQuantityControllerTest {
    private val durationItem = WatchTypeItem(
        id = "running",
        name = "Running",
        category = "cardio",
        iconName = "Activity",
        isPunya = true,
        calculationMethod = "duration",
        unitName = "min",
        intervalStep = 15,
        pointsPerInterval = 30.0,
        allowDecimals = false,
        hasIntensityMultiplier = true,
        maxQuantity = 1440.0
    )

    private val largeRangeRepItem = WatchTypeItem(
        id = "distance_metres",
        name = "Distance",
        category = "cardio",
        iconName = "Activity",
        isPunya = true,
        calculationMethod = "repetition",
        unitName = "m",
        intervalStep = 100,
        pointsPerInterval = 5.0,
        allowDecimals = false,
        maxQuantity = 100000.0
    )

    private val decimalPapaItem = WatchTypeItem(
        id = "cigarette",
        name = "Cigarettes",
        category = "smoking",
        iconName = "Cigarette",
        isPunya = false,
        calculationMethod = "per_unit",
        unitName = "cigarette",
        intervalStep = 1,
        pointsPerInterval = 10.0,
        allowDecimals = true,
        maxQuantity = 100.0
    )

    @Test
    fun slowClockwiseAlwaysIncrementsByOneUnitNeverIntervalStep() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 30.0
        var time = 1000L

        for (i in 1..4) {
            time += 220L // slow deliberate turn
            val next = controller.onRotaryScroll(36f, time, qty, durationItem)
            assertNotNull(next)
            qty = next!!
        }

        // Must be 34 (+1 x 4), NOT 30 + (15 * 4) = 90
        assertEquals(34.0, qty, 0.001)
    }

    @Test
    fun galaxyWatchLargeHardwareDetentOnSlowTurnMovesStrictlyOneUnit() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 30.0
        var time = 1000L

        // Galaxy Watch physical/haptic detents commonly emit 128px per single click
        for (i in 1..3) {
            time += 200L
            qty = controller.onRotaryScroll(128f, time, qty, largeRangeRepItem)!!
        }
        assertEquals(33.0, qty, 0.001)

        time += 200L
        qty = controller.onRotaryScroll(-128f, time, qty, largeRangeRepItem)!!
        assertEquals(32.0, qty, 0.001)
    }

    @Test
    fun slowAnticlockwiseAlwaysDecrementsByOneUnitAndClampsAboveZero() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 2.0
        val time = 1000L

        qty = controller.onRotaryScroll(-36f, time + 200L, qty, durationItem)!!
        assertEquals(1.0, qty, 0.001)

        // Next decrement must clamp at 1 (never 0 or negative)
        qty = controller.onRotaryScroll(-36f, time + 400L, qty, durationItem)!!
        assertEquals(1.0, qty, 0.001)
    }

    @Test
    fun quarterTurnFastSpinStaysControlledAndDoesNotJumpToMax() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 30.0
        var time = 2000L

        // 8-tick quarter-turn fast burst with typical 64px Samsung detent impulses
        for (i in 1..8) {
            time += 25L
            qty = controller.onRotaryScroll(64f, time, qty, durationItem) ?: qty
        }

        // Controlled progressive curve: 30 + 1 + 1 + 2 + 5 + 10 + 10 + 10 + 25 = 94 (never jumping near 1440)
        assertEquals(94.0, qty, 0.001)
        assertTrue(qty < 200.0)
    }

    @Test
    fun moderateAndFasterSpinsFollowGradualStepTiers() {
        val moderateController = RotaryQuantityController(detentThresholdPx = 36f)
        var modQty = 1.0
        var modTime = 1000L
        var lastModDelta = 0.0

        for (i in 1..10) {
            modTime += 110L
            val next = moderateController.onRotaryScroll(36f, modTime, modQty, largeRangeRepItem)!!
            lastModDelta = next - modQty
            assertTrue("Moderate speed step should never exceed 10, got $lastModDelta", lastModDelta <= 10.0)
            modQty = next
        }
        assertEquals(10.0, lastModDelta, 0.001)
        assertEquals(57.0, modQty, 0.001)

        val fasterController = RotaryQuantityController(detentThresholdPx = 36f)
        var fastQty = 1.0
        var fastTime = 5000L
        var lastFastDelta = 0.0

        for (i in 1..12) {
            fastTime += 65L
            val next = fasterController.onRotaryScroll(64f, fastTime, fastQty, largeRangeRepItem)!!
            lastFastDelta = next - fastQty
            assertTrue("Faster speed step (<85ms) should not reach 50, got $lastFastDelta", lastFastDelta <= 25.0)
            fastQty = next
        }
        assertEquals(25.0, lastFastDelta, 0.001)
        assertEquals(150.0, fastQty, 0.001)
    }

    @Test
    fun durationItemCapsMaxAdaptiveStepAtFiftyEvenDuringExtremeSpin() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 1.0
        var time = 1000L
        var maxObservedStep = 0.0

        for (i in 1..25) {
            time += 20L
            val next = controller.onRotaryScroll(128f, time, qty, durationItem)!!
            val delta = next - qty
            if (delta > maxObservedStep) {
                maxObservedStep = delta
            }
            qty = next
        }

        assertEquals(50.0, maxObservedStep, 0.001)
    }

    @Test
    fun sustainedFastSpinAcceleratesToReachFiveThousandAndSlowsBackDown() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 20.0
        var time = 5000L

        // Sustained rapid clockwise spin (dt = 20ms, fast burst)
        for (i in 1..60) {
            time += 20L
            val next = controller.onRotaryScroll(72f, time, qty, largeRangeRepItem)
            if (next != null) {
                qty = next
            }
        }
        assertTrue("Expected fast spin to easily surpass 5000, got $qty", qty >= 5000.0)

        // Pause briefly then reverse slowly by 1 detent -> must step by exact 1 unit
        val pausedTime = time + 400L
        val fineAdjusted = controller.onRotaryScroll(-36f, pausedTime, qty, largeRangeRepItem)!!
        assertEquals(qty - 1.0, fineAdjusted, 0.001)
    }

    @Test
    fun reversingDirectionResetsResidualPixelsAndMomentumImmediately() {
        val controller = RotaryQuantityController(detentThresholdPx = 36f)
        var qty = 50.0
        var time = 1000L

        // Build clockwise momentum
        for (i in 1..5) {
            time += 25L
            qty = controller.onRotaryScroll(72f, time, qty, largeRangeRepItem) ?: qty
        }
        assertTrue(qty > 60.0)

        // Immediate anticlockwise reversal (even with 128px hardware click) must reset momentum to -1 unit
        val reversed = controller.onRotaryScroll(-128f, time + 25L, qty, largeRangeRepItem)!!
        assertEquals(qty - 1.0, reversed, 0.001)
    }

    @Test
    fun plusMinusStepperUsesSingleUnitSteps() {
        assertEquals(31.0, QuantityValidator.stepByOneUnit(30.0, +1, durationItem), 0.001)
        assertEquals(29.0, QuantityValidator.stepByOneUnit(30.0, -1, durationItem), 0.001)
        assertEquals(1.0, QuantityValidator.stepByOneUnit(1.0, -1, durationItem), 0.001)
    }

    @Test
    fun directNumericInputValidationRejectsInvalidValues() {
        assertFalse(QuantityValidator.parseAndValidate("", durationItem).isValid)
        assertFalse(QuantityValidator.parseAndValidate("0", durationItem).isValid)
        assertFalse(QuantityValidator.parseAndValidate("-12", durationItem).isValid)
        assertFalse(QuantityValidator.parseAndValidate("12.5", durationItem).isValid)
        assertFalse(QuantityValidator.parseAndValidate("2000", durationItem).isValid)

        val valid45 = QuantityValidator.parseAndValidate("45", durationItem)
        assertTrue(valid45.isValid)
        assertEquals(45.0, valid45.normalizedValue, 0.001)

        val valid5000 = QuantityValidator.parseAndValidate("5000", largeRangeRepItem)
        assertTrue(valid5000.isValid)
        assertEquals(5000.0, valid5000.normalizedValue, 0.001)

        val validDecimal = QuantityValidator.parseAndValidate("1.5", decimalPapaItem)
        assertTrue(validDecimal.isValid)
        assertEquals(1.5, validDecimal.normalizedValue, 0.001)
    }

    @Test
    fun offlineKarmaEstimatorSupportsArbitraryQuantities() {
        val cfg = WatchConfig.defaultFallback()
        val customDuration = durationItem.copy(intervalStep = 120, pointsPerInterval = 120.0, hasIntensityMultiplier = false)
        // 45 min with threshold/interval 120 min at moderate + bonus >= 45 min (+10) -> 45 + 10 = 55
        val est = WatchKarmaEstimator.estimateKarma(customDuration, 45.0, cfg, null)
        assertEquals(55.0, est, 0.001)

        val papaEst = WatchKarmaEstimator.estimateKarma(decimalPapaItem, 1.5, cfg, null)
        assertEquals(-15.0, papaEst, 0.001)
    }

    @Test
    fun directionalEdgeGlowTracksRealChangesIgnoresClampedNoOpsAndEasesToIdle() {
        val glow = DirectionalEdgeGlowStateMachine(idleTimeoutMs = 450L)
        assertEquals(EdgeGlowDirection.IDLE, glow.direction)

        // Clamped boundary (min 1 -> 1) must NOT trigger directional glow
        assertEquals(EdgeGlowDirection.IDLE, glow.onQuantityChanged(1.0, 1.0, 1000L))

        // Real increase triggers INCREASING
        assertEquals(EdgeGlowDirection.INCREASING, glow.onQuantityChanged(1.0, 2.0, 1100L))
        assertEquals(EdgeGlowDirection.INCREASING, glow.checkIdleTimeout(1350L))

        // Rapid reversal switches cleanly to DECREASING and resets idle timer to 1400
        assertEquals(EdgeGlowDirection.DECREASING, glow.onQuantityChanged(2.0, 1.0, 1400L))

        // Clamped at min after decreasing must NOT extend or flip away before timeout
        assertEquals(EdgeGlowDirection.DECREASING, glow.onQuantityChanged(1.0, 1.0, 1450L))
        assertEquals(EdgeGlowDirection.DECREASING, glow.checkIdleTimeout(1800L))

        // Idle timeout returns cleanly to IDLE 450ms after last real change (1400 + 450 = 1850)
        assertEquals(EdgeGlowDirection.IDLE, glow.checkIdleTimeout(1850L))
    }

    @Test
    fun edgeGlowVisualSpecProvidesSmoothMonotonicProgressionAndThemeColors() {
        val punyaDecreasing = EdgeGlowVisualSpec.compute(isPunya = true, progress = EdgeGlowVisualSpec.PROGRESS_DECREASING)
        val punyaIdle = EdgeGlowVisualSpec.compute(isPunya = true, progress = EdgeGlowVisualSpec.PROGRESS_IDLE)
        val punyaIncreasing = EdgeGlowVisualSpec.compute(isPunya = true, progress = EdgeGlowVisualSpec.PROGRESS_INCREASING)

        assertEquals(GoldBright, punyaIdle.coreColor)
        assertEquals(GoldPrimary, punyaIdle.haloColor)

        // Dimmed on decrease without disappearing, noticeably higher at idle, bright on increase
        assertTrue(punyaDecreasing.coreAlpha > 0.1f)
        assertTrue(punyaDecreasing.coreAlpha < punyaIdle.coreAlpha)
        assertTrue(punyaIdle.coreAlpha < punyaIncreasing.coreAlpha)
        assertTrue(punyaDecreasing.strokeScale < punyaIdle.strokeScale)
        assertTrue(punyaIdle.strokeScale < punyaIncreasing.strokeScale)

        // Smooth monotonic interpolation across intermediate points (no abrupt spikes)
        val samples = listOf(0.0f, 0.15f, 0.35f, 0.65f, 1.0f).map {
            EdgeGlowVisualSpec.compute(isPunya = true, progress = it)
        }
        for (i in 0 until samples.lastIndex) {
            assertTrue(samples[i].coreAlpha < samples[i + 1].coreAlpha)
            assertTrue(samples[i].midAlpha < samples[i + 1].midAlpha)
            assertTrue(samples[i].outerAlpha < samples[i + 1].outerAlpha)
            assertTrue(samples[i].strokeScale < samples[i + 1].strokeScale)
        }

        // Papa mode uses Crimson palette with identical smooth brightness curve
        val papaDecreasing = EdgeGlowVisualSpec.compute(isPunya = false, progress = EdgeGlowVisualSpec.PROGRESS_DECREASING)
        val papaIdle = EdgeGlowVisualSpec.compute(isPunya = false, progress = EdgeGlowVisualSpec.PROGRESS_IDLE)
        val papaIncreasing = EdgeGlowVisualSpec.compute(isPunya = false, progress = EdgeGlowVisualSpec.PROGRESS_INCREASING)

        assertEquals(CrimsonBright, papaIdle.coreColor)
        assertEquals(CrimsonEmber, papaIdle.haloColor)
        assertTrue(papaDecreasing.coreAlpha > 0.1f && papaDecreasing.coreAlpha < papaIdle.coreAlpha)
        assertTrue(papaIdle.coreAlpha < papaIncreasing.coreAlpha)
    }
}
