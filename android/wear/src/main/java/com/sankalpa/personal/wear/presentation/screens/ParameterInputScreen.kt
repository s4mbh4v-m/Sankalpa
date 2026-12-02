package com.sankalpa.personal.wear.presentation.screens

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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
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
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.input.RotaryQuantityController
import com.sankalpa.personal.wear.presentation.theme.*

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
    val focusRequester = remember { FocusRequester() }
    val rotaryController = remember(item.id) { RotaryQuantityController() }

    var value by remember(item.id, initialQuantity) {
        mutableDoubleStateOf(QuantityValidator.clamp(initialQuantity, item))
    }
    var selectedIntensity by remember(item.id, initialIntensity) {
        mutableStateOf(initialIntensity)
    }
    var showKeypad by remember { mutableStateOf(false) }

    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val formattedValue = QuantityValidator.formatQuantity(value)
    val estimatedKarma = WatchKarmaEstimator.estimateKarma(
        item = item,
        quantity = value,
        config = watchConfig,
        intensity = if (item.hasIntensityMultiplier) selectedIntensity else null
    )

    // Re-request rotary focus whenever this screen is active and the keypad overlay is closed
    LaunchedEffect(showKeypad) {
        if (!showKeypad) {
            runCatching { focusRequester.requestFocus() }
        }
    }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark)
    ) {
        if (showKeypad) {
            NumericKeypadOverlay(
                item = item,
                initialValue = value,
                onConfirm = { newVal ->
                    value = QuantityValidator.clamp(newVal, item)
                    rotaryController.reset()
                    showKeypad = false
                },
                onCancel = {
                    showKeypad = false
                }
            )
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .onRotaryScrollEvent { event ->
                        val next = rotaryController.onRotaryScroll(
                            verticalScrollPixels = event.verticalScrollPixels,
                            uptimeMillis = event.uptimeMillis,
                            currentValue = value,
                            item = item
                        )
                        if (next != null && next != value) {
                            value = next
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        }
                        true
                    }
                    .focusRequester(focusRequester)
                    .focusable()
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Header with Back & Cancel affordances
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(24.dp)
                                .clip(CircleShape)
                                .background(SurfaceDark)
                                .border(1.dp, CardBorder, CircleShape)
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

                        Text(
                            text = item.name.uppercase(),
                            color = themeColor,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                            textAlign = TextAlign.Center
                        )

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
                    modifier = Modifier.fillMaxWidth(0.96f),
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
                            backgroundColor = SurfaceDark,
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
                            .padding(horizontal = 4.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(SurfaceDark.copy(alpha = 0.7f))
                            .border(1.dp, CardBorder, RoundedCornerShape(14.dp))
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
                            backgroundColor = SurfaceDark,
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
                                        .background(if (selected) themeColor else SurfaceDark)
                                        .border(
                                            1.dp,
                                            if (selected) themeColor else CardBorder,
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
                        text = "Est. $sign$karmaFormatted Karma · Bezel or tap #",
                        color = TextMuted,
                        fontSize = 8.sp,
                        maxLines = 1
                    )

                    Button(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            onValueConfirmed(value, selectedIntensity)
                        },
                        modifier = Modifier
                            .fillMaxWidth(0.82f)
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
        }
    }
}
