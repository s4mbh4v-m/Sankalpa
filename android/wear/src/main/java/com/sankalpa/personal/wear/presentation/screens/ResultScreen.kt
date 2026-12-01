package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Warning
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.SubmissionResult
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ResultScreen(
    result: SubmissionResult,
    onDone: () -> Unit,
    onRetry: () -> Unit
) {
    val haptic = LocalHapticFeedback.current

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 14.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            if (result.success) {
                // SUCCESS STATE
                val isPositive = result.pointsAwarded >= 0
                val ptsColor = if (isPositive) GoldPrimary else CrimsonBright
                val sign = if (isPositive) "+" else ""

                Icon(
                    imageVector = Icons.Default.Check,
                    contentDescription = "Success",
                    tint = SuccessGreen,
                    modifier = Modifier.size(24.dp)
                )

                Spacer(modifier = Modifier.height(2.dp))

                Text(
                    text = "$sign${result.pointsAwarded.toInt()} KARMA",
                    color = ptsColor,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold
                )

                Text(
                    text = "Balance: ${result.resultingBalance.toInt()} Karma",
                    color = TextPrimary,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium
                )

                if (result.isDuplicate) {
                    Text(
                        text = "(Already Recorded)",
                        color = TextMuted,
                        fontSize = 9.sp
                    )
                }

                Spacer(modifier = Modifier.height(8.dp))

                Button(
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onDone()
                    },
                    modifier = Modifier
                        .fillMaxWidth(0.75f)
                        .height(34.dp),
                    shape = RoundedCornerShape(17.dp),
                    colors = ButtonDefaults.primaryButtonColors(
                        backgroundColor = GoldPrimary,
                        contentColor = BackgroundDark
                    )
                ) {
                    Text(
                        text = "DONE",
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.sp,
                        color = BackgroundDark
                    )
                }
            } else {
                // FAILURE STATE
                Icon(
                    imageVector = Icons.Default.Warning,
                    contentDescription = "Error",
                    tint = CrimsonBright,
                    modifier = Modifier.size(22.dp)
                )

                Spacer(modifier = Modifier.height(2.dp))

                val errorHeadline = when (result.errorCode) {
                    "PHONE_APP_NOT_ACTIVE" -> "Phone App Inactive"
                    "PHONE_UNREACHABLE" -> "Phone Disconnected"
                    "TIMEOUT" -> "Timed Out"
                    "TYPE_DISABLED" -> "Type Disabled"
                    else -> "Entry Failed"
                }

                Text(
                    text = errorHeadline,
                    color = CrimsonBright,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )

                Text(
                    text = result.errorMessage ?: "Please retry with SANKALPA open on phone.",
                    color = TextSecondary,
                    fontSize = 9.sp,
                    textAlign = TextAlign.Center,
                    maxLines = 2
                )

                Spacer(modifier = Modifier.height(8.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(0.9f),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        onClick = onDone,
                        modifier = Modifier
                            .weight(1f)
                            .height(34.dp),
                        shape = RoundedCornerShape(17.dp),
                        colors = ButtonDefaults.secondaryButtonColors(
                            backgroundColor = SurfaceDark,
                            contentColor = TextPrimary
                        )
                    ) {
                        Text(text = "CANCEL", fontSize = 10.sp)
                    }

                    Button(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            onRetry()
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(34.dp),
                        shape = RoundedCornerShape(17.dp),
                        colors = ButtonDefaults.primaryButtonColors(
                            backgroundColor = GoldPrimary,
                            contentColor = BackgroundDark
                        )
                    ) {
                        Text(text = "RETRY", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = BackgroundDark)
                    }
                }
            }
        }
    }
}
