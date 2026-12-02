package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Warning
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.LocalWatchEntry
import com.sankalpa.personal.wear.data.SyncStage
import com.sankalpa.personal.wear.data.SyncStatus
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ResultScreen(
    entry: LocalWatchEntry,
    lastKnownBalance: Double?,
    onDone: () -> Unit,
    onOpenQueue: () -> Unit,
    onRetryRejected: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    val isRejected = entry.syncStatus == SyncStatus.REJECTED
    val karmaVal = entry.displayKarma()
    val isPositive = karmaVal >= 0
    val isPunyaEntry = entry.category == "punya" || isPositive
    val visualTheme = if (isPunyaEntry) WearVisualTheme.PUNYA else WearVisualTheme.PAPA
    val surfaceTint = if (isPunyaEntry) SurfacePunya else SurfacePapa
    val borderTint = if (isPunyaEntry) BorderPunya else BorderPapa
    val karmaColor = if (isPositive) GoldPrimary else CrimsonBright
    val sign = if (isPositive) "+" else ""
    val formattedKarma = QuantityValidator.formatQuantity(karmaVal)

    val isAuthoritative = entry.authoritativeKarma != null
    val statusBadge = when {
        isRejected -> "Rejected by Phone"
        entry.syncStage == SyncStage.PHONE_LEDGER_COMMITTED -> "Committed to Ledger"
        entry.syncStage == SyncStage.PHONE_INBOX_STORED -> "Stored on Phone (Inbox)"
        else -> "Saved Offline · Queued"
    }
    val statusBadgeColor = when {
        isRejected -> CrimsonBright
        entry.syncStage == SyncStage.PHONE_LEDGER_COMMITTED -> SuccessGreen
        entry.syncStage == SyncStage.PHONE_INBOX_STORED -> GoldLight
        else -> WarningAmber
    }

    Scaffold(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.fillMaxSize()) {
            SankalpaThemedBackground(theme = visualTheme)

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                if (isRejected) {
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = "Rejected",
                        tint = CrimsonBright,
                        modifier = Modifier.size(22.dp)
                    )
                    Spacer(modifier = Modifier.height(3.dp))
                    Text(
                        text = "Phone Validation Failed",
                        color = CrimsonBright,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = entry.lastError ?: "Disabled or invalid rule on phone",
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
                                .height(32.dp),
                            shape = RoundedCornerShape(16.dp),
                            colors = ButtonDefaults.secondaryButtonColors(
                                backgroundColor = surfaceTint,
                                contentColor = TextPrimary
                            )
                        ) {
                            Text(text = "DISMISS", fontSize = 9.sp)
                        }
                        Button(
                            onClick = {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onRetryRejected()
                            },
                            modifier = Modifier
                                .weight(1f)
                                .height(32.dp),
                            shape = RoundedCornerShape(16.dp),
                            colors = ButtonDefaults.primaryButtonColors(
                                backgroundColor = GoldPrimary,
                                contentColor = BackgroundDark
                            )
                        ) {
                            Text(text = "RETRY", fontSize = 9.sp, fontWeight = FontWeight.Bold, color = BackgroundDark)
                        }
                    }
                } else {
                    Icon(
                        imageVector = if (entry.syncStage == SyncStage.PHONE_LEDGER_COMMITTED) {
                            Icons.Default.Check
                        } else {
                            Icons.Default.Schedule
                        },
                        contentDescription = "Saved",
                        tint = statusBadgeColor,
                        modifier = Modifier.size(22.dp)
                    )

                    Spacer(modifier = Modifier.height(2.dp))

                    Text(
                        text = "$sign$formattedKarma KARMA",
                        color = karmaColor,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold
                    )

                    if (!isAuthoritative) {
                        Text(
                            text = if (isPunyaEntry) {
                                "Est. excl. streaks · Final set by phone"
                            } else {
                                "Offline estimate · Final set by phone"
                            },
                            color = TextMuted,
                            fontSize = 7.5.sp,
                            textAlign = TextAlign.Center,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    } else {
                        Text(
                            text = "Final Karma from phone",
                            color = SuccessGreen,
                            fontSize = 7.5.sp,
                            textAlign = TextAlign.Center,
                            maxLines = 1
                        )
                    }

                    Text(
                        text = "${entry.typeName} · ${entry.formattedQuantity()} ${entry.unitName}",
                        color = TextPrimary,
                        fontSize = 10.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )

                    Spacer(modifier = Modifier.height(4.dp))

                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(surfaceTint)
                            .border(0.8.dp, statusBadgeColor.copy(alpha = 0.6f), RoundedCornerShape(10.dp))
                            .clickable { onOpenQueue() }
                            .padding(horizontal = 8.dp, vertical = 2.dp)
                    ) {
                        Text(
                            text = statusBadge,
                            color = statusBadgeColor,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    if (lastKnownBalance != null && isAuthoritative) {
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = "Balance: ${QuantityValidator.formatQuantity(lastKnownBalance)} Karma",
                            color = TextSecondary,
                            fontSize = 9.sp
                        )
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    val doneBgColor = if (isPunyaEntry) GoldPrimary else CrimsonBright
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
                            backgroundColor = doneBgColor,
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
                }
            }
        }
    }
}
