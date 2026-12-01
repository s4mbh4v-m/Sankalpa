package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.WatchDiagnostics
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun DiagnosticScreen(
    diagnostics: WatchDiagnostics,
    onRefresh: () -> Unit,
    onBack: () -> Unit
) {
    val listState = rememberScalingLazyListState()

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark)
    ) {
        ScalingLazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 10.dp),
            state = listState,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Header
            item {
                Text(
                    text = "DIAGNOSTICS",
                    color = GoldPrimary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.sp
                )
            }

            // Package / App ID
            item {
                DiagCard(
                    title = "App ID",
                    value = diagnostics.currentAppId,
                    isGood = true
                )
            }

            // Play Services Status
            item {
                DiagCard(
                    title = "Play Services",
                    value = diagnostics.playServicesStatus,
                    isGood = diagnostics.playServicesAvailable
                )
            }

            // Target Node & Discovery Method
            item {
                val hasTarget = diagnostics.targetNodeId != null
                DiagCard(
                    title = "Target Phone Node",
                    value = if (hasTarget) {
                        "${diagnostics.targetNodeName ?: "Unknown"}\nVia: ${diagnostics.discoveryMethod}\nID: ${diagnostics.targetNodeId?.take(10)}..."
                    } else {
                        "None Resolved"
                    },
                    isGood = hasTarget
                )
            }

            // Capability
            item {
                DiagCard(
                    title = "Capability: phone_service",
                    value = if (diagnostics.capabilityFound) {
                        "FOUND (${diagnostics.capabilityNodeIds.size} node)"
                    } else {
                        "NOT DETECTED"
                    },
                    isGood = diagnostics.capabilityFound
                )
            }

            // Connected Nodes Count & List
            item {
                val count = diagnostics.connectedNodes.size
                DiagCard(
                    title = "Connected Nodes ($count)",
                    value = if (count == 0) {
                        "0 nodes (Bluetooth disconnected?)"
                    } else {
                        diagnostics.connectedNodes.joinToString("\n") { n ->
                            "• ${n.displayName} (nearby: ${n.isNearby})"
                        }
                    },
                    isGood = count > 0
                )
            }

            // Ping Result
            item {
                val pingText = if (!diagnostics.lastPingSent) {
                    "Not Sent"
                } else if (diagnostics.lastPingSuccess) {
                    "PONG OK (${diagnostics.lastPingLatencyMs}ms)"
                } else {
                    "FAILED / TIMEOUT"
                }
                DiagCard(
                    title = "Phone Ping",
                    value = pingText,
                    isGood = diagnostics.lastPingSuccess
                )
            }

            // Error Detail (if any)
            if (diagnostics.lastErrorMessage != null || diagnostics.lastErrorDetail != null) {
                item {
                    DiagCard(
                        title = "Last Error",
                        value = "${diagnostics.lastErrorMessage ?: ""}\n${diagnostics.lastErrorDetail ?: ""}".trim(),
                        isGood = false
                    )
                }
            }

            // Actions
            item {
                Row(
                    modifier = Modifier.padding(top = 8.dp, bottom = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    CompactButton(
                        onClick = onRefresh,
                        colors = ButtonDefaults.primaryButtonColors(
                            backgroundColor = GoldPrimary,
                            contentColor = BackgroundDark
                        )
                    ) {
                        Icon(imageVector = Icons.Default.Refresh, contentDescription = "Refresh", modifier = Modifier.size(16.dp))
                    }

                    CompactButton(
                        onClick = onBack,
                        colors = ButtonDefaults.secondaryButtonColors()
                    ) {
                        Icon(imageVector = Icons.Default.ArrowBack, contentDescription = "Back", modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun DiagCard(
    title: String,
    value: String,
    isGood: Boolean
) {
    Card(
        onClick = {},
        enabled = false,
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        backgroundPainter = CardDefaults.cardBackgroundPainter(
            startBackgroundColor = SurfaceDark,
            endBackgroundColor = SurfaceDark
        ),
        contentColor = TextPrimary
    ) {
        Column(modifier = Modifier.padding(4.dp)) {
            Text(
                text = title,
                color = if (isGood) GoldLight else CrimsonBright,
                fontSize = 9.sp,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = value,
                color = TextPrimary,
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace
            )
        }
    }
}
