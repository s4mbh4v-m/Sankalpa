package com.sankalpa.personal.wear.presentation.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Backspace
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun NumericKeypadOverlay(
    item: WatchTypeItem,
    initialValue: Double,
    onConfirm: (Double) -> Unit,
    onCancel: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val surfaceTint = if (item.isPunya) SurfacePunya else SurfacePapa
    val borderTint = if (item.isPunya) BorderPunya else BorderPapa

    // Replace-on-first-digit UX: initial value is shown immediately, tapping any digit starts fresh
    var inputText by remember(initialValue) { mutableStateOf(QuantityValidator.formatQuantity(initialValue)) }
    var replaceOnNextDigit by remember(initialValue) { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    BackHandler(enabled = true) {
        onCancel()
    }

    fun appendToken(token: String) {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        errorMessage = null

        if (replaceOnNextDigit) {
            replaceOnNextDigit = false
            inputText = when (token) {
                "." -> "0."
                else -> token
            }
            return
        }

        if (token == ".") {
            if (!item.allowDecimals || inputText.contains(".")) return
            inputText = if (inputText.isEmpty()) "0." else "$inputText."
            return
        }

        if (inputText.length >= 7) return
        inputText = if (inputText == "0") token else inputText + token
    }

    fun backspace() {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        errorMessage = null
        replaceOnNextDigit = false
        if (inputText.isNotEmpty()) {
            inputText = inputText.dropLast(1)
        }
    }

    fun clearAll() {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        errorMessage = null
        replaceOnNextDigit = false
        inputText = ""
    }

    fun tryConfirm() {
        val validation = QuantityValidator.parseAndValidate(inputText, item)
        if (!validation.isValid) {
            errorMessage = validation.errorMessage ?: "Invalid value"
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            return
        }
        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        onConfirm(validation.normalizedValue)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Readout + unit
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.Center,
                modifier = Modifier.fillMaxWidth()
            ) {
                val displayText = if (inputText.isEmpty()) "0" else inputText
                val readoutSize = when {
                    displayText.length >= 6 -> 16.sp
                    displayText.length >= 4 -> 19.sp
                    else -> 21.sp
                }
                Text(
                    text = displayText,
                    color = if (inputText.isEmpty()) TextMuted else TextPrimary,
                    fontSize = readoutSize,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = item.unitName,
                    color = themeColor,
                    fontSize = 10.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(bottom = 2.dp)
                )
            }
            if (errorMessage != null) {
                Text(
                    text = errorMessage!!,
                    color = CrimsonBright,
                    fontSize = 9.sp,
                    maxLines = 1,
                    textAlign = TextAlign.Center
                )
            }
        }

        // 4x3 Keypad Grid + Cancel/Confirm footer
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(3.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            val rows = listOf(
                listOf("1", "2", "3"),
                listOf("4", "5", "6"),
                listOf("7", "8", "9"),
                listOf(if (item.allowDecimals) "." else "CLR", "0", "DEL")
            )

            rows.forEach { row ->
                Row(
                    modifier = Modifier.fillMaxWidth(0.92f),
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    row.forEach { key ->
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(26.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(surfaceTint)
                                .border(0.8.dp, borderTint, RoundedCornerShape(8.dp))
                                .clickable {
                                    when (key) {
                                        "DEL" -> backspace()
                                        "CLR" -> clearAll()
                                        else -> appendToken(key)
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            if (key == "DEL") {
                                Icon(
                                    imageVector = Icons.Default.Backspace,
                                    contentDescription = "Backspace",
                                    tint = TextSecondary,
                                    modifier = Modifier.size(13.dp)
                                )
                            } else {
                                Text(
                                    text = key,
                                    color = if (key == "CLR") TextSecondary else TextPrimary,
                                    fontSize = if (key == "CLR") 9.sp else 13.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }
                    }
                }
            }
        }

        // Action row: Cancel & Confirm
        Row(
            modifier = Modifier.fillMaxWidth(0.76f),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(28.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(surfaceTint)
                    .border(1.dp, borderTint, RoundedCornerShape(14.dp))
                    .clickable { onCancel() },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.Close,
                    contentDescription = "Cancel",
                    tint = TextSecondary,
                    modifier = Modifier.size(15.dp)
                )
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(28.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(themeColor)
                    .clickable { tryConfirm() },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Default.Check,
                    contentDescription = "Confirm",
                    tint = Color(0xFF09090C),
                    modifier = Modifier.size(16.dp)
                )
            }
        }
    }
}
