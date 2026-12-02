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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Remove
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
import com.sankalpa.personal.wear.data.WatchKarmaEstimator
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
    initialIntensity: String,
    onValueConfirmed: (Double, String) -> Unit,
    onBack: () -> Unit,
    onCancel: () -> Unit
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
    var selectedIntensity by remember(item.id, initialIntensity) {
        mutableStateOf(initialIntensity)
    }
    var showKeypad by remember { mutableStateOf(false) }

    var glowDirection by remember(item.id) { mutableStateOf(EdgeGlowDirection.IDLE) }
    var isPlaced by remember { mutableStateOf(false) }
    var hasRotaryFocus by remember { mutableStateOf(false) }

    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val surfaceTint = if (item.isPunya) SurfacePunya else SurfacePapa
    val borderTint = if (item.isPunya) BorderPunya else BorderPapa
    val visualTheme = if (item.isPunya) WearVisualTheme.PUNYA else WearVisualTheme.PAPA

    val formattedValue = QuantityValidator.formatQuantity(value)
    val estimatedKarma = WatchKarmaEstimator.estimateKarma(
        item = item,
        quantity = value,
        config = watchConfig,
        intensity = if (item.hasIntensityMultiplier) selectedIntensity else null
    )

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
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 14.dp, vertical = 11.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.SpaceBetween
                    ) {
                        // Header with Back, Sacred Symbol + Item Name, & Cancel
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(24.dp)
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
                                        modifier = Modifier.size(13.dp)
                                    )
                                }

                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    modifier = Modifier.weight(1f, fill = false)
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

                                Text(
                                    text = "CANCEL",
                                    color = TextMuted,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable { onCancel() }
                                        .padding(horizontal = 4.dp, vertical = 2.dp)
                                )
                            }
                        }

                        // Precision Stepper + Tappable Numeric Entry Target + Rotary Support
                        Row(
                            modifier = Modifier.fillMaxWidth(0.95f),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            val canDecrement = value > QuantityValidator.effectiveMin(item)
                            Button(
                                onClick = {
                                    val next = QuantityValidator.stepByOneUnit(value, -1, item)
                                    if (next != value) {
                                        value = next
                                        rotaryController.reset()
                                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    }
                                },
                                enabled = canDecrement,
                                modifier = Modifier.size(36.dp),
                                shape = CircleShape,
                                colors = ButtonDefaults.secondaryButtonColors(
                                    backgroundColor = surfaceTint,
                                    contentColor = TextPrimary
                                )
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Remove,
                                    contentDescription = "Decrease by 1",
                                    modifier = Modifier.size(16.dp)
                                )
                            }

                            // Tappable Display -> opens Numeric Keypad
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier
                                    .weight(1f)
                                    .padding(horizontal = 5.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(surfaceTint)
                                    .border(1.dp, borderTint, RoundedCornerShape(14.dp))
                                    .clickable { showKeypad = true }
                                    .padding(horizontal = 6.dp, vertical = 4.dp)
                            ) {
                                val qtyFontSize = when {
                                    formattedValue.length >= 6 -> 16.sp
                                    formattedValue.length >= 4 -> 19.sp
                                    else -> 22.sp
                                }
                                Text(
                                    text = formattedValue,
                                    color = TextPrimary,
                                    fontSize = qtyFontSize,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1
                                )
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Text(
                                        text = item.unitName,
                                        color = TextSecondary,
                                        fontSize = 9.sp,
                                        maxLines = 1
                                    )
                                    Icon(
                                        imageVector = Icons.Default.Edit,
                                        contentDescription = "Type quantity",
                                        tint = themeColor,
                                        modifier = Modifier.size(9.dp)
                                    )
                                }
                            }

                            val canIncrement = value < QuantityValidator.effectiveMax(item)
                            Button(
                                onClick = {
                                    val next = QuantityValidator.stepByOneUnit(value, +1, item)
                                    if (next != value) {
                                        value = next
                                        rotaryController.reset()
                                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    }
                                },
                                enabled = canIncrement,
                                modifier = Modifier.size(36.dp),
                                shape = CircleShape,
                                colors = ButtonDefaults.secondaryButtonColors(
                                    backgroundColor = surfaceTint,
                                    contentColor = TextPrimary
                                )
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Add,
                                    contentDescription = "Increase by 1",
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }

                        // Intensity selector (if applicable) + Karma preview + NEXT
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            if (item.hasIntensityMultiplier) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    listOf(
                                        "low" to "LOW",
                                        "moderate" to "MED",
                                        "high" to "HIGH",
                                        "vigorous" to "VIG"
                                    ).forEach { (key, label) ->
                                        val selected = selectedIntensity == key
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(8.dp))
                                                .background(if (selected) themeColor else surfaceTint)
                                                .border(
                                                    1.dp,
                                                    if (selected) themeColor else borderTint,
                                                    RoundedCornerShape(8.dp)
                                                )
                                                .clickable {
                                                    selectedIntensity = key
                                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                }
                                                .padding(horizontal = 6.dp, vertical = 2.dp)
                                        ) {
                                            Text(
                                                text = label,
                                                color = if (selected) BackgroundDark else TextSecondary,
                                                fontSize = 8.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                }
                            }

                            val sign = if (estimatedKarma >= 0) "+" else ""
                            val karmaFormatted = QuantityValidator.formatQuantity(estimatedKarma)
                            Text(
                                text = "Est. $sign$karmaFormatted Karma",
                                color = TextSecondary,
                                fontSize = 9.sp,
                                maxLines = 1
                            )

                            Button(
                                onClick = {
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                    onValueConfirmed(value, selectedIntensity)
                                },
                                modifier = Modifier
                                    .fillMaxWidth(0.80f)
                                    .height(34.dp),
                                shape = RoundedCornerShape(17.dp),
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
