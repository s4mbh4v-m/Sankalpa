package com.sankalpa.personal.wear.presentation.input

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import com.sankalpa.personal.wear.presentation.theme.*
import kotlin.math.min

enum class EdgeGlowDirection {
    IDLE,
    INCREASING,
    DECREASING
}

/**
 * Pure Kotlin state machine tracking bezel-driven quantity direction and idle return.
 * Only transitions when quantity strictly increases or decreases; clamped boundaries
 * produce zero change and never trigger a false increase/decrease glow transition.
 */
class DirectionalEdgeGlowStateMachine(
    val idleTimeoutMs: Long = 450L
) {
    var direction: EdgeGlowDirection = EdgeGlowDirection.IDLE
        private set

    var lastChangeTimeMs: Long = 0L
        private set

    fun onQuantityChanged(
        previousValue: Double,
        newValue: Double,
        nowMs: Long
    ): EdgeGlowDirection {
        return when {
            newValue > previousValue -> {
                direction = EdgeGlowDirection.INCREASING
                lastChangeTimeMs = nowMs
                direction
            }
            newValue < previousValue -> {
                direction = EdgeGlowDirection.DECREASING
                lastChangeTimeMs = nowMs
                direction
            }
            else -> direction
        }
    }

    fun checkIdleTimeout(nowMs: Long): EdgeGlowDirection {
        if (direction != EdgeGlowDirection.IDLE && nowMs - lastChangeTimeMs >= idleTimeoutMs) {
            direction = EdgeGlowDirection.IDLE
        }
        return direction
    }

    fun reset() {
        direction = EdgeGlowDirection.IDLE
        lastChangeTimeMs = 0L
    }
}

data class EdgeGlowVisualValues(
    val coreAlpha: Float,
    val midAlpha: Float,
    val outerAlpha: Float,
    val strokeScale: Float,
    val coreColor: Color,
    val haloColor: Color
)

/**
 * Computes phase-locked continuous perimeter glow intensities from a single [0f..1f] progress scalar:
 *  - 0.00f = DECREASING (dimmed noticeably, never disappears)
 *  - 0.35f = IDLE (steady, subtle, clearly visible baseline)
 *  - 1.00f = INCREASING (bright radiant gold/crimson)
 */
object EdgeGlowVisualSpec {
    const val PROGRESS_DECREASING = 0.0f
    const val PROGRESS_IDLE = 0.35f
    const val PROGRESS_INCREASING = 1.0f

    fun targetProgress(direction: EdgeGlowDirection): Float = when (direction) {
        EdgeGlowDirection.DECREASING -> PROGRESS_DECREASING
        EdgeGlowDirection.IDLE -> PROGRESS_IDLE
        EdgeGlowDirection.INCREASING -> PROGRESS_INCREASING
    }

    private fun lerp(start: Float, stop: Float, fraction: Float): Float {
        return start + (stop - start) * fraction.coerceIn(0f, 1f)
    }

    fun compute(isPunya: Boolean, progress: Float): EdgeGlowVisualValues {
        val p = progress.coerceIn(0f, 1f)
        val (coreAlpha, midAlpha, outerAlpha, strokeScale) = if (p <= PROGRESS_IDLE) {
            val t = p / PROGRESS_IDLE
            listOf(
                lerp(0.16f, 0.38f, t),
                lerp(0.05f, 0.14f, t),
                lerp(0.02f, 0.05f, t),
                lerp(0.86f, 1.00f, t)
            )
        } else {
            val t = (p - PROGRESS_IDLE) / (PROGRESS_INCREASING - PROGRESS_IDLE)
            listOf(
                lerp(0.38f, 0.94f, t),
                lerp(0.14f, 0.38f, t),
                lerp(0.05f, 0.16f, t),
                lerp(1.00f, 1.36f, t)
            )
        }

        val coreColor = if (isPunya) GoldBright else CrimsonBright
        val haloColor = if (isPunya) GoldPrimary else CrimsonEmber

        return EdgeGlowVisualValues(
            coreAlpha = coreAlpha,
            midAlpha = midAlpha,
            outerAlpha = outerAlpha,
            strokeScale = strokeScale,
            coreColor = coreColor,
            haloColor = haloColor
        )
    }
}

private val IdleReturnEasing = CubicBezierEasing(0.37f, 0.0f, 0.63f, 1.0f)

/**
 * Fluid, continuous circular perimeter edge glow for circular Wear OS screens.
 * Uses a single continuous Animatable scalar so all glow strokes interpolate in lockstep,
 * preserving animation velocity smoothly across rapid Bright <-> Dim reversals and Idle returns
 * with zero recompositions during frames.
 */
@Composable
fun DirectionalEdgeGlowOverlay(
    isPunya: Boolean,
    direction: EdgeGlowDirection,
    modifier: Modifier = Modifier
) {
    val progressAnim = remember { Animatable(EdgeGlowVisualSpec.PROGRESS_IDLE) }

    LaunchedEffect(direction) {
        val target = EdgeGlowVisualSpec.targetProgress(direction)
        if (direction == EdgeGlowDirection.IDLE) {
            progressAnim.animateTo(
                targetValue = target,
                animationSpec = tween(durationMillis = 720, easing = IdleReturnEasing)
            )
        } else {
            progressAnim.animateTo(
                targetValue = target,
                animationSpec = spring(
                    dampingRatio = Spring.DampingRatioNoBouncy,
                    stiffness = 135f
                )
            )
        }
    }

    Canvas(modifier = modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        val minDim = min(w, h)
        if (minDim <= 0f) return@Canvas

        val insetPx = 1.75.dp.toPx()
        val radius = (minDim / 2f) - insetPx
        if (radius <= 0f) return@Canvas

        val visual = EdgeGlowVisualSpec.compute(isPunya = isPunya, progress = progressAnim.value)
        val center = Offset(w / 2f, h / 2f)
        val coreStrokePx = 1.8.dp.toPx() * visual.strokeScale
        val midStrokePx = 3.6.dp.toPx() * visual.strokeScale
        val outerStrokePx = 6.2.dp.toPx() * visual.strokeScale

        drawCircle(
            color = visual.haloColor.copy(alpha = visual.outerAlpha),
            radius = radius,
            center = center,
            style = Stroke(width = outerStrokePx)
        )
        drawCircle(
            color = visual.haloColor.copy(alpha = visual.midAlpha),
            radius = radius,
            center = center,
            style = Stroke(width = midStrokePx)
        )
        drawCircle(
            color = visual.coreColor.copy(alpha = visual.coreAlpha),
            radius = radius,
            center = center,
            style = Stroke(width = coreStrokePx)
        )
    }
}
