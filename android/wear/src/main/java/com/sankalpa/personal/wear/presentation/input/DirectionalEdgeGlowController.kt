package com.sankalpa.personal.wear.presentation.input

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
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
    val idleTimeoutMs: Long = 400L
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

/**
 * Thin, continuous circular perimeter edge glow for circular Wear OS screens.
 * - Idle: constant subtle baseline (no idle pulsing)
 * - Increasing quantity: smoothly brightens
 * - Decreasing quantity: smoothly dims (never disappears completely)
 * - Stops rotating: smoothly eases back to baseline
 */
@Composable
fun DirectionalEdgeGlowOverlay(
    isPunya: Boolean,
    direction: EdgeGlowDirection,
    modifier: Modifier = Modifier
) {
    val targetCoreAlpha = when (direction) {
        EdgeGlowDirection.IDLE -> 0.36f
        EdgeGlowDirection.INCREASING -> 0.94f
        EdgeGlowDirection.DECREASING -> 0.14f
    }
    val targetHaloAlpha = when (direction) {
        EdgeGlowDirection.IDLE -> 0.13f
        EdgeGlowDirection.INCREASING -> 0.40f
        EdgeGlowDirection.DECREASING -> 0.04f
    }
    val targetStrokeFactor = when (direction) {
        EdgeGlowDirection.IDLE -> 1.0f
        EdgeGlowDirection.INCREASING -> 1.45f
        EdgeGlowDirection.DECREASING -> 0.78f
    }

    val animDuration = if (direction == EdgeGlowDirection.IDLE) 420 else 130
    val coreAlpha by animateFloatAsState(
        targetValue = targetCoreAlpha,
        animationSpec = tween(durationMillis = animDuration, easing = FastOutSlowInEasing),
        label = "edgeGlowCoreAlpha"
    )
    val haloAlpha by animateFloatAsState(
        targetValue = targetHaloAlpha,
        animationSpec = tween(durationMillis = animDuration, easing = FastOutSlowInEasing),
        label = "edgeGlowHaloAlpha"
    )
    val strokeFactor by animateFloatAsState(
        targetValue = targetStrokeFactor,
        animationSpec = tween(durationMillis = animDuration, easing = FastOutSlowInEasing),
        label = "edgeGlowStrokeFactor"
    )

    val coreColor = if (isPunya) GoldBright else CrimsonBright
    val haloColor = if (isPunya) GoldPrimary else CrimsonEmber

    Canvas(modifier = modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        val minDim = min(w, h)
        if (minDim <= 0f) return@Canvas

        val insetPx = 1.75.dp.toPx()
        val radius = (minDim / 2f) - insetPx
        if (radius <= 0f) return@Canvas

        val center = Offset(w / 2f, h / 2f)
        val baseStrokePx = 1.8.dp.toPx() * strokeFactor
        val haloStrokePx = 4.6.dp.toPx() * strokeFactor

        drawCircle(
            color = haloColor.copy(alpha = haloAlpha),
            radius = radius,
            center = center,
            style = Stroke(width = haloStrokePx)
        )
        drawCircle(
            color = coreColor.copy(alpha = coreAlpha),
            radius = radius,
            center = center,
            style = Stroke(width = baseStrokePx)
        )
    }
}
