package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.ConnectionState
import com.sankalpa.personal.wear.data.LocalWatchEntry
import com.sankalpa.personal.wear.data.SyncStage
import com.sankalpa.personal.wear.data.SyncStatus
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.BindRotaryFocusEffect
import com.sankalpa.personal.wear.presentation.input.QuantityValidator
import com.sankalpa.personal.wear.presentation.theme.*
import kotlinx.coroutines.launch

@Composable
fun SyncQueueScreen(
    entries: List<LocalWatchEntry>,
    pendingCount: Int,
    isSyncing: Boolean,
    connectionState: ConnectionState,
    lastSyncAt: String?,
    onSyncNow: () -> Unit,
    onRetryEntry: (String) -> Unit,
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
                contentPadding = PaddingValues(top = 20.dp, bottom = 28.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                item {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(24.dp)
                                .clip(CircleShape)
                                .background(SurfaceDark.copy(alpha = 0.85f))
                                .border(1.dp, CardBorder, CircleShape)
                                .clickable { onBack() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.ArrowBack,
                                contentDescription = "Back",
                                tint = TextSecondary,
                                modifier = Modifier.size(13.dp)
                            )
                        }

                        Text(
                            text = "WATCH QUEUE",
                            color = GoldPrimary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.sp
                        )

                        Box(
                            modifier = Modifier
                                .size(24.dp)
                                .clip(CircleShape)
                                .background(if (isSyncing) SurfaceDark else GoldPrimary)
                                .clickable(enabled = !isSyncing) { onSyncNow() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.Refresh,
                                contentDescription = "Sync Now",
                                tint = if (isSyncing) GoldPrimary else BackgroundDark,
                                modifier = Modifier.size(13.dp)
                            )
                        }
                    }
                }

                item {
                    val connLabel = when (connectionState) {
                        ConnectionState.READY -> "Phone Active"
                        ConnectionState.PHONE_BACKGROUND_READY -> "Phone Background Ready"
                        ConnectionState.CHECKING -> "Checking Phone..."
                        ConnectionState.DISCONNECTED -> "Offline (Local Safe)"
                    }
                    val syncTimeShort = lastSyncAt?.substringAfter("T")?.take(5) ?: "Never"
                    Text(
                        text = "$connLabel · Pending: $pendingCount · Last: $syncTimeShort UTC",
                        color = TextSecondary,
                        fontSize = 8.sp,
                        textAlign = TextAlign.Center
                    )
                }

                if (entries.isEmpty()) {
                    item {
                        Text(
                            text = "No watch entries recorded yet.",
                            color = TextMuted,
                            fontSize = 10.sp,
                            modifier = Modifier.padding(top = 12.dp)
                        )
                    }
                } else {
                    items(entries, key = { it.clientRequestId }) { entry ->
                        val statusText = when {
                            entry.syncStatus == SyncStatus.REJECTED -> "REJECTED"
                            entry.syncStatus == SyncStatus.PENDING -> "QUEUED"
                            entry.syncStage == SyncStage.PHONE_LEDGER_COMMITTED -> "SYNCED"
                            else -> "ON PHONE"
                        }
                        val statusColor = when {
                            entry.syncStatus == SyncStatus.REJECTED -> CrimsonBright
                            entry.syncStatus == SyncStatus.PENDING -> WarningAmber
                            entry.syncStage == SyncStage.PHONE_LEDGER_COMMITTED -> SuccessGreen
                            else -> GoldLight
                        }
                        val karmaVal = entry.displayKarma()
                        val sign = if (karmaVal >= 0) "+" else ""
                        val timeLabel = entry.timestamp.substringBefore(".").replace("T", " ").takeLast(8).take(5)
                        val cardBorder = if (karmaVal >= 0) BorderPunya else BorderPapa

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(SurfaceDark.copy(alpha = 0.88f))
                                .border(1.dp, cardBorder, RoundedCornerShape(14.dp))
                                .padding(horizontal = 10.dp, vertical = 7.dp)
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = entry.typeName,
                                        color = TextPrimary,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = statusText,
                                        color = statusColor,
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = "${entry.formattedQuantity()} ${entry.unitName} · $timeLabel",
                                        color = TextSecondary,
                                        fontSize = 9.sp
                                    )
                                    val isEstimate = entry.authoritativeKarma == null && entry.syncStatus != SyncStatus.REJECTED
                                    val karmaDisplay = if (isEstimate) {
                                        "~$sign${QuantityValidator.formatQuantity(karmaVal)} est."
                                    } else {
                                        "$sign${QuantityValidator.formatQuantity(karmaVal)}"
                                    }
                                    Text(
                                        text = karmaDisplay,
                                        color = if (karmaVal >= 0) GoldPrimary else CrimsonBright,
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }

                                if (entry.syncStatus == SyncStatus.REJECTED) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(top = 2.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = entry.lastError ?: "Error",
                                            color = CrimsonBright,
                                            fontSize = 8.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Text(
                                            text = "RETRY",
                                            color = GoldPrimary,
                                            fontSize = 8.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier
                                                .clickable { onRetryEntry(entry.clientRequestId) }
                                                .padding(horizontal = 4.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
