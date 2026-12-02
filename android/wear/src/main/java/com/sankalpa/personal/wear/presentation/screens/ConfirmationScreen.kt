package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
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
    intensity: String?,
    watchConfig: WatchConfig,
    connectionState: ConnectionState,
    isSubmitting: Boolean,
    onSubmit: () -> Unit,
    onBack: () -> Unit,
    onCancel: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val surfaceTint = if (item.isPunya) SurfacePunya else SurfacePapa
    val borderTint = if (item.isPunya) BorderPunya else BorderPapa
    val visualTheme = if (item.isPunya) WearVisualTheme.PUNYA else WearVisualTheme.PAPA
    val realmText = if (item.isPunya) "PUNYA" else "PAPA"

    val isFixed = item.isFixedMethod()
    val formattedQty = QuantityValidator.formatQuantity(quantity)
    val summaryText = if (isFixed) {
        "Fixed Event"
    } else if (item.hasIntensityMultiplier && !intensity.isNullOrEmpty()) {
        "$formattedQty ${item.unitName} · ${intensity.uppercase()}"
    } else {
        "$formattedQty ${item.unitName}"
    }

    val estKarma = WatchKarmaEstimator.estimateKarma(
        item = item,
        quantity = quantity,
        config = watchConfig,
        intensity = if (item.hasIntensityMultiplier) intensity else null
    )
    val sign = if (estKarma >= 0) "+" else ""
    val karmaLabel = "Est. $sign${QuantityValidator.formatQuantity(estKarma)} Karma"

    Scaffold(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.fillMaxSize()) {
            SankalpaThemedBackground(theme = visualTheme)

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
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
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            if (item.isPunya) {
                                PunyaDharmaSymbol(modifier = Modifier.size(11.dp), color = themeColor)
                            } else {
                                PapaTrishulaSymbol(modifier = Modifier.size(11.dp), color = themeColor)
                            }
                            Text(
                                text = realmText,
                                color = themeColor,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Text(
                            text = item.name,
                            color = TextPrimary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = summaryText,
                            color = TextSecondary,
                            fontSize = 11.sp,
                            maxLines = 1
                        )
                        Text(
                            text = karmaLabel,
                            color = themeColor,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(5.dp),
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
                                onSubmit()
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth(0.86f)
                            .height(34.dp),
                        enabled = !isSubmitting,
                        shape = RoundedCornerShape(17.dp),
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
                        modifier = Modifier.fillMaxWidth(0.8f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(24.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(surfaceTint)
                                .border(0.8.dp, borderTint, RoundedCornerShape(12.dp))
                                .clickable(enabled = !isSubmitting) { onBack() },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(text = "Back", color = TextPrimary, fontSize = 9.sp, fontWeight = FontWeight.Medium)
                        }

                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(24.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(surfaceTint)
                                .border(0.8.dp, borderTint, RoundedCornerShape(12.dp))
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
