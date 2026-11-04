package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ConfirmationScreen(
    item: WatchTypeItem,
    value: Int,
    isSubmitting: Boolean,
    onSubmit: () -> Unit,
    onBack: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright
    val realmText = if (item.isPunya) "PUNYA" else "PAPA"

    val isFixed = item.calculationMethod == "fixed" || item.calculationMethod == "fixed_cost"
    val summaryText = if (isFixed) {
        "Fixed Event"
    } else {
        "$value ${item.unitName}"
    }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = "CONFIRM ENTRY",
                color = TextSecondary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium,
                letterSpacing = 1.sp
            )

            Spacer(modifier = Modifier.height(4.dp))

            // Summary Card
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.92f)
                    .clip(RoundedCornerShape(14.dp))
                    .background(SurfaceDark)
                    .border(1.dp, themeColor, RoundedCornerShape(14.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = realmText,
                        color = themeColor,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = item.name,
                        color = TextPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = summaryText,
                        color = TextSecondary,
                        fontSize = 11.sp
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // SUBMIT BUTTON
            Button(
                onClick = {
                    if (!isSubmitting) {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onSubmit()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth(0.85f)
                    .height(38.dp),
                enabled = !isSubmitting,
                shape = RoundedCornerShape(19.dp),
                colors = ButtonDefaults.primaryButtonColors(
                    backgroundColor = themeColor,
                    contentColor = BackgroundDark
                )
            ) {
                Text(
                    text = if (isSubmitting) "RECORDING..." else "RECORD ENTRY",
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp,
                    color = BackgroundDark
                )
            }
        }
    }
}
