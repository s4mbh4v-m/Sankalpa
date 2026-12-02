package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.ConnectionState
import com.sankalpa.personal.wear.data.WatchConfig
import com.sankalpa.personal.wear.data.WatchKarmaEstimator
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.components.PapaTrishulaSymbol
import com.sankalpa.personal.wear.presentation.components.PunyaDharmaSymbol
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ConfirmationScreen(
    item: WatchTypeItem,
    quantity: Double,
    initialIntensity: String?,
    watchConfig: WatchConfig,
    connectionState: ConnectionState,
    isSubmitting: Boolean,
    onIntensityChange: (String) -> Unit = {},
    onSubmit: (String?) -> Unit,
    onBack: () -> Unit,
    onCancel: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val surfaceTint = if (item.isPunya) SurfacePunya else SurfacePapa
    val borderTint = if (item.isPunya) BorderPunya else BorderPapa
    val visualTheme = if (item.isPunya) WearVisualTheme.PUNYA else WearVisualTheme.PAPA
    val realmText = if (item.isPunya) "PUNYA" else "PAPA"

    var selectedIntensity by remember(item.id, initialIntensity) {
        mutableStateOf(initialIntensity ?: "moderate")
    }
    val activeIntensity = if (item.hasIntensityMultiplier) selectedIntensity else null

    val isFixed = item.isFixedMethod()
    val formattedQty = QuantityValidator.formatQuantity(quantity)
    val summaryText = if (isFixed) {
        "Fixed Event"
    } else if (activeIntensity != null) {
        val displayIntensity = when (activeIntensity) {
            "moderate" -> "Medium"
            "low" -> "Low"
            "high" -> "High"
            "vigorous" -> "Vigorous"
            else -> activeIntensity
        }
        "$formattedQty ${item.unitName} · $displayIntensity"
    } else {
        "$formattedQty ${item.unitName}"
    }

    val estKarma = WatchKarmaEstimator.estimateKarma(
        item = item,
        quantity = quantity,
        config = watchConfig,
        intensity = activeIntensity
    )
    val sign = if (estKarma >= 0) "+" else ""
    val karmaLabel = "Est. $sign${QuantityValidator.formatQuantity(estKarma)} Karma"

    Scaffold(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.fillMaxSize()) {
            SankalpaThemedBackground(theme = visualTheme)

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "CONFIRM ENTRY",
                    color = TextSecondary,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    letterSpacing = 1.sp
                )

                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.92f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(surfaceTint)
                        .border(1.dp, themeColor, RoundedCornerShape(14.dp))
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            if (item.isPunya) {
                                PunyaDharmaSymbol(modifier = Modifier.size(10.dp), color = themeColor)
                            } else {
                                PapaTrishulaSymbol(modifier = Modifier.size(10.dp), color = themeColor)
                            }
                            Text(
                                text = realmText,
                                color = themeColor,
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Text(
                            text = item.name,
                            color = TextPrimary,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = summaryText,
                            color = TextSecondary,
                            fontSize = 10.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = karmaLabel,
                            color = themeColor,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = if (item.isPunya) {
                                "Excludes streak bonus · Phone sets final"
                            } else {
                                "Estimate · Phone confirms final"
                            },
                            color = TextMuted,
                            fontSize = 7.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                if (item.hasIntensityMultiplier) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        listOf(
                            "low" to "Low",
                            "moderate" to "Medium",
                            "high" to "High",
                            "vigorous" to "Vigorous"
                        ).forEach { (key, label) ->
                            val selected = selectedIntensity == key
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (selected) themeColor else surfaceTint)
                                    .border(
                                        width = 0.8.dp,
                                        color = if (selected) themeColor else borderTint,
                                        shape = RoundedCornerShape(8.dp)
                                    )
                                    .clickable(enabled = !isSubmitting) {
                                        selectedIntensity = key
                                        onIntensityChange(key)
                                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    }
                                    .padding(horizontal = 6.dp, vertical = 3.dp)
                            ) {
                                Text(
                                    text = label,
                                    color = if (selected) BackgroundDark else TextSecondary,
                                    fontSize = 8.sp,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    val syncNote = if (connectionState == ConnectionState.DISCONNECTED) {
                        "Saves locally · syncs when phone connects"
                    } else {
                        "Saves on watch & syncs to phone"
                    }
                    Text(
                        text = syncNote,
                        color = TextMuted,
                        fontSize = 8.sp,
                        maxLines = 1
                    )

                    Button(
                        onClick = {
                            if (!isSubmitting) {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onSubmit(activeIntensity)
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth(0.84f)
                            .height(32.dp),
                        enabled = !isSubmitting,
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.primaryButtonColors(
                            backgroundColor = themeColor,
                            contentColor = BackgroundDark
                        )
                    ) {
                        Text(
                            text = if (isSubmitting) "SAVING..." else "RECORD ENTRY",
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp,
                            color = BackgroundDark
                        )
                    }

                    // Clear Back & Cancel affordances
                    Row(
                        modifier = Modifier.fillMaxWidth(0.76f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(22.dp)
                                .clip(RoundedCornerShape(11.dp))
                                .background(surfaceTint)
                                .border(0.8.dp, borderTint, RoundedCornerShape(11.dp))
                                .clickable(enabled = !isSubmitting) { onBack() },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(text = "Back", color = TextPrimary, fontSize = 9.sp, fontWeight = FontWeight.Medium)
                        }

                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(22.dp)
                                .clip(RoundedCornerShape(11.dp))
                                .background(surfaceTint)
                                .border(0.8.dp, borderTint, RoundedCornerShape(11.dp))
                                .clickable(enabled = !isSubmitting) { onCancel() },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(text = "Cancel", color = TextSecondary, fontSize = 9.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                }
            }
        }
    }
}

