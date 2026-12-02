package com.sankalpa.personal.wear.presentation.screens

import android.os.SystemClock
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.WatchConfig
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.LocalRotaryFallbackDispatcher
import com.sankalpa.personal.wear.presentation.components.PapaTrishulaSymbol
import com.sankalpa.personal.wear.presentation.components.PunyaDharmaSymbol
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.BindRotaryFocusEffect
import com.sankalpa.personal.wear.presentation.input.DirectionalEdgeGlowOverlay
import com.sankalpa.personal.wear.presentation.input.DirectionalEdgeGlowStateMachine
import com.sankalpa.personal.wear.presentation.input.EdgeGlowDirection
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.input.RotaryQuantityController
import com.sankalpa.personal.wear.presentation.theme.*
import kotlinx.coroutines.delay

@Composable
fun ParameterInputScreen(
    item: WatchTypeItem,
    watchConfig: WatchConfig,
    initialQuantity: Double,
    onValueConfirmed: (Double) -> Unit,
    onBack: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val fallbackDispatcher = LocalRotaryFallbackDispatcher.current
    val focusRequester = remember { FocusRequester() }
    val rotaryController = remember(item.id) { RotaryQuantityController() }
    val glowMachine = remember(item.id) { DirectionalEdgeGlowStateMachine(idleTimeoutMs = 450L) }

    val valueState = remember(item.id, initialQuantity) {
        mutableDoubleStateOf(QuantityValidator.clamp(initialQuantity, item))
    }
    var value by valueState
    var showKeypad by remember { mutableStateOf(false) }

    var glowDirection by remember(item.id) { mutableStateOf(EdgeGlowDirection.IDLE) }
    var isPlaced by remember { mutableStateOf(false) }
    var hasRotaryFocus by remember { mutableStateOf(false) }

    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val surfaceTint = if (item.isPunya) SurfacePunya else SurfacePapa
    val borderTint = if (item.isPunya) BorderPunya else BorderPapa
    val visualTheme = if (item.isPunya) WearVisualTheme.PUNYA else WearVisualTheme.PAPA

    val formattedValue = QuantityValidator.formatQuantity(value)

    fun processRotaryPixels(verticalScrollPixels: Float, eventTimeMs: Long): Boolean {
        if (showKeypad) return false
        val previous = valueState.doubleValue
        val next = rotaryController.onRotaryScroll(
            verticalScrollPixels = verticalScrollPixels,
            uptimeMillis = eventTimeMs,
            currentValue = previous,
            item = item
        )
        if (next != null && next != previous) {
            valueState.doubleValue = next
            glowDirection = glowMachine.onQuantityChanged(
                previousValue = previous,
                newValue = next,
                nowMs = SystemClock.uptimeMillis()
            )
            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        }
        return true
    }

    // Automatically ease directional edge glow back to steady baseline without restarting on every tick
    LaunchedEffect(glowDirection) {
        while (glowDirection != EdgeGlowDirection.IDLE) {
            val now = SystemClock.uptimeMillis()
            val remaining = (glowMachine.lastChangeTimeMs + glowMachine.idleTimeoutMs) - now
            if (remaining <= 0L) {
                glowDirection = glowMachine.checkIdleTimeout(now)
                break
            }
            delay(remaining)
        }
    }

    // Register hardware rotary fallback only while numeric keypad is closed
    DisposableEffect(fallbackDispatcher, showKeypad, item.id) {
        if (fallbackDispatcher != null && !showKeypad) {
            fallbackDispatcher.activeHandler = { pixels, eventTime ->
                processRotaryPixels(pixels, eventTime)
            }
        }
        onDispose {
            if (fallbackDispatcher != null) {
                fallbackDispatcher.activeHandler = null
            }
        }
    }

    // Acquire and maintain rotary focus cleanly inside SwipeDismissableNavHost
    BindRotaryFocusEffect(
        focusRequester = focusRequester,
        enabled = !showKeypad,
        isPlaced = isPlaced,
        hasFocus = hasRotaryFocus
    )

    Scaffold(
        modifier = Modifier.fillMaxSize()
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            SankalpaThemedBackground(theme = visualTheme)

            if (showKeypad) {
                NumericKeypadOverlay(
                    item = item,
                    initialValue = value,
                    onConfirm = { newVal ->
                        value = QuantityValidator.clamp(newVal, item)
                        rotaryController.reset()
                        glowMachine.reset()
                        glowDirection = EdgeGlowDirection.IDLE
                        showKeypad = false
                    },
                    onCancel = {
                        showKeypad = false
                    }
                )
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .onGloballyPositioned {
                            if (!isPlaced) isPlaced = true
                        }
                        .onRotaryScrollEvent { event ->
                            processRotaryPixels(event.verticalScrollPixels, event.uptimeMillis)
                        }
                        .focusRequester(focusRequester)
                        .onFocusChanged { focusState ->
                            hasRotaryFocus = focusState.hasFocus
                        }
                        .focusable()
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 16.dp, vertical = 12.dp)
                    ) {
                        // Top section: single centered Back arrow strictly above symbol + title
                        Column(
                            modifier = Modifier
                                .align(Alignment.TopCenter)
                                .fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(26.dp)
                                    .clip(CircleShape)
                                    .background(surfaceTint)
                                    .border(1.dp, borderTint, CircleShape)
                                    .clickable { onBack() },
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.ArrowBack,
                                    contentDescription = "Back",
                                    tint = TextSecondary,
                                    modifier = Modifier.size(14.dp)
                                )
                            }

                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                modifier = Modifier.padding(horizontal = 12.dp)
                            ) {
                                if (item.isPunya) {
                                    PunyaDharmaSymbol(modifier = Modifier.size(12.dp), color = themeColor)
                                } else {
                                    PapaTrishulaSymbol(modifier = Modifier.size(12.dp), color = themeColor)
                                }
                                Text(
                                    text = item.name.uppercase(),
                                    color = themeColor,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }

                        // Center: large tappable quantity display + unit label
                        Column(
                            modifier = Modifier
                                .align(Alignment.Center)
                                .clip(RoundedCornerShape(18.dp))
                                .background(surfaceTint)
                                .border(1.dp, borderTint, RoundedCornerShape(18.dp))
                                .clickable { showKeypad = true }
                                .padding(horizontal = 24.dp, vertical = 10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            val qtyFontSize = when {
                                formattedValue.length >= 6 -> 24.sp
                                formattedValue.length >= 4 -> 28.sp
                                else -> 34.sp
                            }
                            Text(
                                text = formattedValue,
                                color = TextPrimary,
                                fontSize = qtyFontSize,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                textAlign = TextAlign.Center
                            )
                            Text(
                                text = item.unitName,
                                color = TextSecondary,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                textAlign = TextAlign.Center
                            )
                        }

                        // Bottom: primary NEXT CTA
                        Button(
                            onClick = {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onValueConfirmed(value)
                            },
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth(0.76f)
                                .height(36.dp),
                            shape = RoundedCornerShape(18.dp),
                            colors = ButtonDefaults.primaryButtonColors(
                                backgroundColor = themeColor,
                                contentColor = BackgroundDark
                            )
                        ) {
                            Text(
                                text = "NEXT",
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp,
                                color = BackgroundDark
                            )
                        }
                    }

                    // Thin, continuous circular directional edge glow following Watch 8 perimeter
                    DirectionalEdgeGlowOverlay(
                        isPunya = item.isPunya,
                        direction = glowDirection
                    )
                }
            }
        }
    }
}

