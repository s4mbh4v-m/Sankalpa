package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ParameterInputScreen(
    item: WatchTypeItem,
    onValueConfirmed: (Int) -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val step = when (item.calculationMethod) {
        "duration", "per_interval" -> if (item.intervalStep > 0) item.intervalStep else 5
        "repetition" -> if (item.intervalStep > 0) item.intervalStep else 5
        else -> 1
    }

    val initialValue = when (item.calculationMethod) {
        "duration", "per_interval" -> 30
        "repetition" -> 20
        "fixed", "fixed_cost" -> 1
        else -> 1
    }

    var value by remember { mutableStateOf(initialValue) }
    val isFixed = item.calculationMethod == "fixed" || item.calculationMethod == "fixed_cost"
    val themeColor = if (item.isPunya) GoldPrimary else CrimsonBright

    // If fixed points, auto-advance or show fixed reward confirmation
    if (isFixed) {
        LaunchedEffect(Unit) {
            onValueConfirmed(1)
        }
    }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = item.name.uppercase(),
                color = themeColor,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(6.dp))

            // Stepper controls
            Row(
                modifier = Modifier.fillMaxWidth(0.95f),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                // DECREMENT BUTTON
                Button(
                    onClick = {
                        if (value > step) {
                            value -= step
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        }
                    },
                    modifier = Modifier.size(38.dp),
                    shape = CircleShape,
                    colors = ButtonDefaults.secondaryButtonColors(
                        backgroundColor = SurfaceDark,
                        contentColor = TextPrimary
                    )
                ) {
                    Icon(imageVector = Icons.Default.Remove, contentDescription = "Decrease", modifier = Modifier.size(16.dp))
                }

                // CURRENT VALUE DISPLAY
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "$value",
                        color = TextPrimary,
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = item.unitName,
                        color = TextSecondary,
                        fontSize = 10.sp
                    )
                }

                // INCREMENT BUTTON
                Button(
                    onClick = {
                        value += step
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    },
                    modifier = Modifier.size(38.dp),
                    shape = CircleShape,
                    colors = ButtonDefaults.secondaryButtonColors(
                        backgroundColor = SurfaceDark,
                        contentColor = TextPrimary
                    )
                ) {
                    Icon(imageVector = Icons.Default.Add, contentDescription = "Increase", modifier = Modifier.size(16.dp))
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            // CONFIRM BUTTON
            Button(
                onClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    onValueConfirmed(value)
                },
                modifier = Modifier
                    .fillMaxWidth(0.85f)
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
    }
}
