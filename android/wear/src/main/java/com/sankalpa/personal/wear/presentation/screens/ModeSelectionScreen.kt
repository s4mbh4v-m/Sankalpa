package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Sync
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.ConnectionState
import com.sankalpa.personal.wear.data.EntryMode
import com.sankalpa.personal.wear.presentation.components.PapaTrishulaSymbol
import com.sankalpa.personal.wear.presentation.components.PunyaDharmaSymbol
import com.sankalpa.personal.wear.presentation.components.SankalpaEquilibriumMark
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ModeSelectionScreen(
    connectionState: ConnectionState,
    pendingCount: Int,
    isSyncing: Boolean,
    lastKnownBalance: Double?,
    onSelectMode: (EntryMode) -> Unit,
    onOpenQueue: () -> Unit,
    onOpenDiagnostics: () -> Unit
) {
    val (statusLabel, statusColor, statusIcon) = when {
        isSyncing -> Triple("Syncing...", GoldPrimary, Icons.Default.Sync)
        pendingCount > 0 -> Triple("$pendingCount Queued", WarningAmber, Icons.Default.Sync)
        connectionState == ConnectionState.READY -> Triple("Phone Active", SuccessGreen, Icons.Default.CloudDone)
        connectionState == ConnectionState.PHONE_BACKGROUND_READY -> Triple("Synced", SuccessGreen, Icons.Default.CloudDone)
        else -> Triple("Offline Ready", GoldLight, Icons.Default.CloudOff)
    }

    Scaffold(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.fillMaxSize()) {
            SankalpaThemedBackground(theme = WearVisualTheme.NEUTRAL)

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Top Brand Emblem + Compact Sync Status Pill
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        SankalpaEquilibriumMark(modifier = Modifier.size(14.dp))
                        Text(
                            text = "SANKALPA",
                            color = GoldPrimary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.5.sp
                        )
                    }

                    Spacer(modifier = Modifier.height(3.dp))

                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(SurfaceDark.copy(alpha = 0.85f))
                            .border(0.8.dp, CardBorder, RoundedCornerShape(10.dp))
                            .clickable { onOpenQueue() }
                            .padding(horizontal = 8.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = statusIcon,
                            contentDescription = statusLabel,
                            tint = statusColor,
                            modifier = Modifier.size(10.dp)
                        )
                        Text(
                            text = statusLabel,
                            color = statusColor,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (lastKnownBalance != null) {
                            Text(
                                text = "· ${QuantityValidator.formatQuantity(lastKnownBalance)}",
                                color = TextSecondary,
                                fontSize = 9.sp,
                                maxLines = 1
                            )
                        }
                    }
                }

                // Primary Action Cards (Punya + Papa themed)
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(0.90f)
                            .height(44.dp)
                            .clip(RoundedCornerShape(22.dp))
                            .background(SurfacePunya)
                            .border(1.4.dp, GoldPrimary.copy(alpha = 0.85f), RoundedCornerShape(22.dp))
                            .clickable { onSelectMode(EntryMode.PUNYA) },
                        contentAlignment = Alignment.Center
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            PunyaDharmaSymbol(modifier = Modifier.size(16.dp), color = GoldPrimary)
                            Column(horizontalAlignment = Alignment.Start) {
                                Text(
                                    text = "+ PUNYA",
                                    color = GoldPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.2.sp
                                )
                                Text(
                                    text = "Virtuous Action",
                                    color = GoldLight,
                                    fontSize = 8.sp
                                )
                            }
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth(0.90f)
                            .height(44.dp)
                            .clip(RoundedCornerShape(22.dp))
                            .background(SurfacePapa)
                            .border(1.4.dp, CrimsonBright.copy(alpha = 0.85f), RoundedCornerShape(22.dp))
                            .clickable { onSelectMode(EntryMode.PAPA) },
                        contentAlignment = Alignment.Center
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            PapaTrishulaSymbol(modifier = Modifier.size(16.dp), color = CrimsonBright)
                            Column(horizontalAlignment = Alignment.Start) {
                                Text(
                                    text = "- PAPA",
                                    color = CrimsonBright,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.2.sp
                                )
                                Text(
                                    text = "Shadow Ledger",
                                    color = TextSecondary,
                                    fontSize = 8.sp
                                )
                            }
                        }
                    }
                }

                // Compact Footer Actions (Queue / Diagnostics)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(SurfaceDark.copy(alpha = 0.85f))
                            .border(0.8.dp, CardBorder, RoundedCornerShape(10.dp))
                            .clickable { onOpenQueue() }
                            .padding(horizontal = 8.dp, vertical = 3.dp)
                    ) {
                        Text(
                            text = if (pendingCount > 0) "Queue ($pendingCount)" else "History",
                            color = if (pendingCount > 0) WarningAmber else TextSecondary,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }

                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(RoundedCornerShape(11.dp))
                            .background(SurfaceDark.copy(alpha = 0.85f))
                            .border(0.8.dp, CardBorder, RoundedCornerShape(11.dp))
                            .clickable { onOpenDiagnostics() },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Info,
                            contentDescription = "Diagnostics",
                            tint = TextSecondary,
                            modifier = Modifier.size(12.dp)
                        )
                    }
                }
            }
        }
    }
}
