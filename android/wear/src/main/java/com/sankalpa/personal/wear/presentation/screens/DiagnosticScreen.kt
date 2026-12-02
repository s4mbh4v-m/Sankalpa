package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.ConnectionState
import com.sankalpa.personal.wear.data.WatchDiagnostics
import com.sankalpa.personal.wear.data.WatchSyncLog
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.BindRotaryFocusEffect
import com.sankalpa.personal.wear.presentation.theme.*
import kotlinx.coroutines.launch

@Composable
fun DiagnosticScreen(
    diagnostics: WatchDiagnostics,
    connectionState: ConnectionState,
    configVersion: String,
    syncLogs: List<WatchSyncLog>,
    onRefresh: () -> Unit,
    onBack: () -> Unit
) {
    val listState = rememberScalingLazyListState()
    val coroutineScope = rememberCoroutineScope()
    val focusRequester = remember { FocusRequester() }
    var isPlaced by remember { mutableStateOf(false) }
    var hasFocus by remember { mutableStateOf(false) }

    BindRotaryFocusEffect(
        focusRequester = focusRequester,
        enabled = true,
        isPlaced = isPlaced,
        hasFocus = hasFocus
    )

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        positionIndicator = {
            PositionIndicator(scalingLazyListState = listState)
        }
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            SankalpaThemedBackground(theme = WearVisualTheme.NEUTRAL)

            ScalingLazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .onGloballyPositioned {
                        if (!isPlaced) isPlaced = true
                    }
                    .onRotaryScrollEvent { event ->
                        coroutineScope.launch {
                            listState.scrollBy(event.verticalScrollPixels)
                        }
                        true
                    }
                    .focusRequester(focusRequester)
                    .onFocusChanged { hasFocus = it.hasFocus }
                    .focusable()
                    .padding(horizontal = 10.dp),
                state = listState,
                contentPadding = PaddingValues(top = 20.dp, bottom = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
            item {
                Text(
                    text = "DIAGNOSTICS",
                    color = GoldPrimary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.sp
                )
            }

            item {
                val connLabel = when (connectionState) {
                    ConnectionState.READY -> "READY (Phone UI Open)"
                    ConnectionState.PHONE_BACKGROUND_READY -> "BACKGROUND READY (UI Closed)"
                    ConnectionState.CHECKING -> "CHECKING..."
                    ConnectionState.DISCONNECTED -> "OFFLINE (Watch Local Active)"
                }
                DiagCard(
                    title = "Sync Connection",
                    value = "$connLabel\nPending Queue: ${diagnostics.pendingWatchCount}\nLast Sync: ${diagnostics.lastSyncAt ?: "Never"}",
                    isGood = connectionState != ConnectionState.DISCONNECTED
                )
            }

            item {
                DiagCard(
                    title = "Config Cache",
                    value = "Version: $configVersion\nApp ID: ${diagnostics.currentAppId}",
                    isGood = true
                )
            }

            item {
                DiagCard(
                    title = "Play Services",
                    value = diagnostics.playServicesStatus,
                    isGood = diagnostics.playServicesAvailable
                )
            }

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

            item {
                val pingText = if (!diagnostics.lastPingSent) {
                    "Not Sent"
                } else if (diagnostics.lastPingSuccess) {
                    "PONG OK (${diagnostics.lastPingLatencyMs}ms)\nPhone UI Open: ${diagnostics.phoneAppForeground}"
                } else {
                    "OFFLINE / TIMEOUT"
                }
                DiagCard(
                    title = "Phone Ping",
                    value = pingText,
                    isGood = diagnostics.lastPingSuccess
                )
            }

            if (diagnostics.lastErrorMessage != null || diagnostics.lastErrorDetail != null) {
                item {
                    DiagCard(
                        title = "Link Status",
                        value = "${diagnostics.lastErrorMessage ?: ""}\n${diagnostics.lastErrorDetail ?: ""}".trim(),
                        isGood = false
                    )
                }
            }

            if (syncLogs.isNotEmpty()) {
                item {
                    DiagCard(
                        title = "Recent Sync Log",
                        value = syncLogs.take(5).joinToString("\n") { log ->
                            val t = log.timestamp.substringAfter("T").take(5)
                            "[$t ${log.level}] ${log.message}"
                        },
                        isGood = true
                    )
                }
            }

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
                        Icon(
                            imageVector = Icons.Default.Refresh,
                            contentDescription = "Refresh",
                            modifier = Modifier.size(16.dp)
                        )
                    }

                    CompactButton(
                        onClick = onBack,
                        colors = ButtonDefaults.secondaryButtonColors()
                    ) {
                        Icon(
                            imageVector = Icons.Default.ArrowBack,
                            contentDescription = "Back",
                            modifier = Modifier.size(16.dp)
                        )
                    }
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
            startBackgroundColor = SurfaceDark.copy(alpha = 0.88f),
            endBackgroundColor = SurfaceDark.copy(alpha = 0.88f)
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
