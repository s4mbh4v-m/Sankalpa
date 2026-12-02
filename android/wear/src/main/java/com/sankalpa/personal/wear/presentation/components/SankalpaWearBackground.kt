package com.sankalpa.personal.wear.presentation.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import com.sankalpa.personal.wear.presentation.theme.*
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Visual theme categories matching the SANKALPA phone app worlds.
 */
enum class WearVisualTheme {
    PUNYA,
    PAPA,
    NEUTRAL
}

/**
 * Circular OLED-adapted atmospheric background and sacred geometric motif matching
 * the SANKALPA phone app's Punya, Papa, and Neutral (Equilibrium) visual identities.
 */
@Composable
fun SankalpaThemedBackground(
    theme: WearVisualTheme,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        val cx = w / 2f
        val cy = h / 2f
        val minDim = min(w, h)

        when (theme) {
            WearVisualTheme.PUNYA -> {
                // Warm charcoal, olive-brown & obsidian base gradient
                drawRect(
                    brush = Brush.verticalGradient(
                        colors = listOf(PunyaBgTop, PunyaBgMid, Color(0xFF1F1A13), PunyaBgBottom)
                    )
                )
                // Radiant golden ambient halo centered near top-middle
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            GoldLight.copy(alpha = 0.14f),
                            GoldPrimary.copy(alpha = 0.22f),
                            GoldBronze.copy(alpha = 0.08f),
                            Color.Transparent
                        ),
                        center = Offset(cx, cy * 0.62f),
                        radius = minDim * 0.68f
                    )
                )
                drawPunyaSunMandala(cx = cx, cy = cy, radius = minDim * 0.44f)
            }

            WearVisualTheme.PAPA -> {
                // Obsidian, charcoal & deep burgundy base gradient
                drawRect(
                    brush = Brush.verticalGradient(
                        colors = listOf(PapaBgTop, PapaBgMid, Color(0xFF2C141E), PapaBgBottom)
                    )
                )
                // Crimson-ember radial glow
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            CrimsonBright.copy(alpha = 0.24f),
                            CrimsonPrimary.copy(alpha = 0.14f),
                            CrimsonDark.copy(alpha = 0.28f),
                            Color.Transparent
                        ),
                        center = Offset(cx, cy * 0.68f),
                        radius = minDim * 0.68f
                    )
                )
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            CrimsonEmber.copy(alpha = 0.10f),
                            Color.Transparent
                        ),
                        center = Offset(cx * 0.35f, cy * 0.9f),
                        radius = minDim * 0.45f
                    )
                )
                drawPapaEclipseTrishula(cx = cx, cy = cy, radius = minDim * 0.44f)
            }

            WearVisualTheme.NEUTRAL -> {
                // Balanced twilight obsidian base transitioning subtly from gold zenith to crimson nadir
                drawRect(
                    brush = Brush.verticalGradient(
                        colors = listOf(NeutralBgTop, NeutralBgMid, Color(0xFF17131A), NeutralBgBottom)
                    )
                )
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            GoldPrimary.copy(alpha = 0.15f),
                            GoldBronze.copy(alpha = 0.06f),
                            Color.Transparent
                        ),
                        center = Offset(cx, cy * 0.48f),
                        radius = minDim * 0.56f
                    )
                )
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            CrimsonBright.copy(alpha = 0.13f),
                            CrimsonDark.copy(alpha = 0.10f),
                            Color.Transparent
                        ),
                        center = Offset(cx, cy * 1.48f),
                        radius = minDim * 0.56f
                    )
                )
                drawNeutralEquilibriumYantra(cx = cx, cy = cy, radius = minDim * 0.43f)
            }
        }

        // Subtle OLED edge vignette so cards & text remain crisp and legible
        drawRect(
            brush = Brush.radialGradient(
                colorStops = arrayOf(
                    0.58f to Color.Transparent,
                    1.0f to Color(0x99070608)
                ),
                center = Offset(cx, cy),
                radius = minDim * 0.54f
            )
        )
    }
}

private fun DrawScope.drawPunyaSunMandala(cx: Float, cy: Float, radius: Float) {
    val dash = PathEffect.dashPathEffect(floatArrayOf(4f, 6f), 0f)
    // Concentric sacred rings
    drawCircle(
        color = GoldPrimary.copy(alpha = 0.16f),
        radius = radius,
        center = Offset(cx, cy),
        style = Stroke(width = 1.2f, pathEffect = dash)
    )
    drawCircle(
        color = GoldBronze.copy(alpha = 0.18f),
        radius = radius * 0.82f,
        center = Offset(cx, cy),
        style = Stroke(width = 1.1f)
    )
    drawCircle(
        color = GoldLight.copy(alpha = 0.12f),
        radius = radius * 0.52f,
        center = Offset(cx, cy),
        style = Stroke(width = 0.9f)
    )

    // 16 subtle radiant sun rays
    val rayCount = 16
    for (i in 0 until rayCount) {
        val angle = (i * (360f / rayCount)) * (PI / 180.0)
        val cosA = cos(angle).toFloat()
        val sinA = sin(angle).toFloat()
        drawLine(
            color = GoldPrimary.copy(alpha = 0.14f),
            start = Offset(cx + cosA * radius * 0.72f, cy + sinA * radius * 0.72f),
            end = Offset(cx + cosA * radius * 0.96f, cy + sinA * radius * 0.96f),
            strokeWidth = 1.1f
        )
    }

    // Sacred upward equilateral triangle
    val upTriangle = Path().apply {
        val topY = cy - radius * 0.66f
        val baseY = cy + radius * 0.42f
        val halfW = radius * 0.62f
        moveTo(cx, topY)
        lineTo(cx + halfW, baseY)
        lineTo(cx - halfW, baseY)
        close()
    }
    drawPath(upTriangle, color = GoldPrimary.copy(alpha = 0.05f))
    drawPath(
        upTriangle,
        color = GoldPrimary.copy(alpha = 0.18f),
        style = Stroke(width = 1.5f, join = StrokeJoin.Round)
    )

    // Central Bindu Diamond
    val d = radius * 0.16f
    val diamond = Path().apply {
        moveTo(cx, cy - d)
        lineTo(cx + d, cy)
        lineTo(cx, cy + d)
        lineTo(cx - d, cy)
        close()
    }
    drawPath(diamond, color = GoldPrimary.copy(alpha = 0.16f), style = Stroke(width = 1.1f))
}

private fun DrawScope.drawPapaEclipseTrishula(cx: Float, cy: Float, radius: Float) {
    val dash = PathEffect.dashPathEffect(floatArrayOf(10f, 8f), 0f)
    // Fractured eclipse rings
    drawCircle(
        color = CrimsonBright.copy(alpha = 0.15f),
        radius = radius,
        center = Offset(cx, cy),
        style = Stroke(width = 1.1f, pathEffect = dash)
    )
    drawCircle(
        color = CrimsonEmber.copy(alpha = 0.12f),
        radius = radius * 0.78f,
        center = Offset(cx, cy),
        style = Stroke(width = 1.1f)
    )

    // Inverted downward triangle (desire / gravity)
    val downTriangle = Path().apply {
        val botY = cy + radius * 0.68f
        val topY = cy - radius * 0.42f
        val halfW = radius * 0.62f
        moveTo(cx, botY)
        lineTo(cx + halfW, topY)
        lineTo(cx - halfW, topY)
        close()
    }
    drawPath(downTriangle, color = CrimsonBright.copy(alpha = 0.05f))
    drawPath(
        downTriangle,
        color = CrimsonBright.copy(alpha = 0.18f),
        style = Stroke(width = 1.5f, join = StrokeJoin.Round)
    )

    // Subtle Trishula trident spear & curved prongs behind central UI
    val spearTop = cy - radius * 0.56f
    val spearBottom = cy + radius * 0.48f
    drawLine(
        color = CrimsonEmber.copy(alpha = 0.16f),
        start = Offset(cx, spearTop),
        end = Offset(cx, spearBottom),
        strokeWidth = 1.5f,
        cap = StrokeCap.Round
    )
    val tridentArc = Path().apply {
        val prongY = cy - radius * 0.25f
        val cupY = cy + radius * 0.16f
        val halfW = radius * 0.28f
        moveTo(cx - halfW, prongY)
        cubicTo(
            cx - halfW, cupY,
            cx - halfW * 0.4f, cupY + radius * 0.06f,
            cx, cupY + radius * 0.06f
        )
        cubicTo(
            cx + halfW * 0.4f, cupY + radius * 0.06f,
            cx + halfW, cupY,
            cx + halfW, prongY
        )
    }
    drawPath(
        tridentArc,
        color = CrimsonBright.copy(alpha = 0.16f),
        style = Stroke(width = 1.4f, cap = StrokeCap.Round)
    )
}

private fun DrawScope.drawNeutralEquilibriumYantra(cx: Float, cy: Float, radius: Float) {
    val dash = PathEffect.dashPathEffect(floatArrayOf(5f, 6f), 0f)
    drawCircle(
        color = GoldPrimary.copy(alpha = 0.13f),
        radius = radius,
        center = Offset(cx, cy),
        style = Stroke(width = 1.0f, pathEffect = dash)
    )
    drawCircle(
        color = CrimsonBright.copy(alpha = 0.11f),
        radius = radius * 0.78f,
        center = Offset(cx, cy),
        style = Stroke(width = 1.0f)
    )

    // Balanced opposing hexagram triangles (Upward Gold + Downward Crimson)
    val upTriangle = Path().apply {
        moveTo(cx, cy - radius * 0.58f)
        lineTo(cx + radius * 0.50f, cy + radius * 0.30f)
        lineTo(cx - radius * 0.50f, cy + radius * 0.30f)
        close()
    }
    val downTriangle = Path().apply {
        moveTo(cx, cy + radius * 0.58f)
        lineTo(cx + radius * 0.50f, cy - radius * 0.30f)
        lineTo(cx - radius * 0.50f, cy - radius * 0.30f)
        close()
    }
    drawPath(upTriangle, color = GoldPrimary.copy(alpha = 0.13f), style = Stroke(width = 1.2f, join = StrokeJoin.Round))
    drawPath(downTriangle, color = CrimsonBright.copy(alpha = 0.12f), style = Stroke(width = 1.2f, join = StrokeJoin.Round))

    // Bindu equilibrium diamond
    val d = radius * 0.14f
    val diamond = Path().apply {
        moveTo(cx, cy - d)
        lineTo(cx + d, cy)
        lineTo(cx, cy + d)
        lineTo(cx - d, cy)
        close()
    }
    drawPath(diamond, color = GoldPrimary.copy(alpha = 0.16f), style = Stroke(width = 1.0f))
}

/**
 * Compact 8-spoke Dharma Wheel matching SacredSymbols.tsx PunyaSymbol.
 */
@Composable
fun PunyaDharmaSymbol(
    modifier: Modifier = Modifier,
    color: Color = GoldPrimary
) {
    Canvas(modifier = modifier) {
        val u = size.minDimension / 24f
        val cx = size.width / 2f
        val cy = size.height / 2f
        drawCircle(color = color, radius = 9.5f * u, center = Offset(cx, cy), style = Stroke(width = 1.5f * u))
        drawLine(color, Offset(12f * u, 2.5f * u), Offset(12f * u, 21.5f * u), strokeWidth = 1.3f * u, cap = StrokeCap.Round)
        drawLine(color, Offset(2.5f * u, 12f * u), Offset(21.5f * u, 12f * u), strokeWidth = 1.3f * u, cap = StrokeCap.Round)
        drawLine(color, Offset(5.28f * u, 5.28f * u), Offset(18.72f * u, 18.72f * u), strokeWidth = 1.2f * u, cap = StrokeCap.Round)
        drawLine(color, Offset(18.72f * u, 5.28f * u), Offset(5.28f * u, 18.72f * u), strokeWidth = 1.2f * u, cap = StrokeCap.Round)
        drawCircle(color = color.copy(alpha = 0.25f), radius = 3.5f * u, center = Offset(cx, cy))
        drawCircle(color = color, radius = 3.5f * u, center = Offset(cx, cy), style = Stroke(width = 1.4f * u))
        drawCircle(color = BinduSpark, radius = 1.2f * u, center = Offset(cx, cy))
    }
}

/**
 * Compact stylized Trishula trident matching SacredSymbols.tsx PapaSymbol.
 */
@Composable
fun PapaTrishulaSymbol(
    modifier: Modifier = Modifier,
    color: Color = CrimsonBright
) {
    Canvas(modifier = modifier) {
        val u = size.minDimension / 24f
        // Central spear & tip
        drawLine(color, Offset(12f * u, 2.5f * u), Offset(12f * u, 20.5f * u), strokeWidth = 1.5f * u, cap = StrokeCap.Round)
        val tip = Path().apply {
            moveTo(9.8f * u, 6f * u)
            lineTo(12f * u, 2.5f * u)
            lineTo(14.2f * u, 6f * u)
        }
        drawPath(tip, color = color, style = Stroke(width = 1.5f * u, cap = StrokeCap.Round, join = StrokeJoin.Round))
        // Curved outer trident crescent prongs
        val crescent = Path().apply {
            moveTo(5.5f * u, 7.5f * u)
            cubicTo(5.5f * u, 13.5f * u, 9f * u, 15.5f * u, 12f * u, 15.5f * u)
            cubicTo(15f * u, 15.5f * u, 18.5f * u, 13.5f * u, 18.5f * u, 7.5f * u)
        }
        drawPath(crescent, color = color, style = Stroke(width = 1.5f * u, cap = StrokeCap.Round, join = StrokeJoin.Round))
        // Crossbar & consequence dot
        drawLine(color, Offset(8f * u, 18f * u), Offset(16f * u, 18f * u), strokeWidth = 1.5f * u, cap = StrokeCap.Round)
        drawCircle(color = color, radius = 1.2f * u, center = Offset(12f * u, 21.2f * u))
    }
}

/**
 * Compact dual-equilibrium SANKALPA emblem matching SankalpaEmblem.tsx.
 */
@Composable
fun SankalpaEquilibriumMark(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val u = size.minDimension / 100f
        val cx = size.width / 2f
        val cy = size.height / 2f
        drawCircle(color = GoldPrimary.copy(alpha = 0.5f), radius = 44f * u, center = Offset(cx, cy), style = Stroke(width = 1.4f * u))
        val up = Path().apply {
            moveTo(50f * u, 15f * u)
            lineTo(78f * u, 65f * u)
            lineTo(22f * u, 65f * u)
            close()
        }
        val down = Path().apply {
            moveTo(50f * u, 85f * u)
            lineTo(78f * u, 35f * u)
            lineTo(22f * u, 35f * u)
            close()
        }
        drawPath(up, color = GoldPrimary, style = Stroke(width = 2.2f * u, join = StrokeJoin.Round))
        drawPath(down, color = CrimsonBright, style = Stroke(width = 2.2f * u, join = StrokeJoin.Round))
        val diamond = Path().apply {
            moveTo(50f * u, 42f * u)
            lineTo(58f * u, 50f * u)
            lineTo(50f * u, 58f * u)
            lineTo(42f * u, 50f * u)
            close()
        }
        drawPath(diamond, color = GoldPrimary)
        drawCircle(color = BinduSpark, radius = 2.5f * u, center = Offset(cx, cy))
    }
}
