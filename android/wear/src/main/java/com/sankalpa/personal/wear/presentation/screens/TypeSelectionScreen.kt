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
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.PositionIndicator
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.EntryMode
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.components.PapaTrishulaSymbol
import com.sankalpa.personal.wear.presentation.components.PunyaDharmaSymbol
import com.sankalpa.personal.wear.presentation.components.SankalpaThemedBackground
import com.sankalpa.personal.wear.presentation.components.WearVisualTheme
import com.sankalpa.personal.wear.presentation.input.BindRotaryFocusEffect
import com.sankalpa.personal.wear.presentation.theme.*
import kotlinx.coroutines.launch

@Composable
fun TypeSelectionScreen(
    mode: EntryMode,
    types: List<WatchTypeItem>,
    isFallbackConfig: Boolean,
    onSelectType: (WatchTypeItem) -> Unit,
    onBack: () -> Unit
) {
    val listState = rememberScalingLazyListState()
    val coroutineScope = rememberCoroutineScope()
    val focusRequester = remember { FocusRequester() }
    var isPlaced by remember { mutableStateOf(false) }
    var hasFocus by remember { mutableStateOf(false) }

    val isPunya = mode == EntryMode.PUNYA
    val themeColor = if (isPunya) GoldPrimary else CrimsonBright
    val surfaceTint = if (isPunya) SurfacePunya else SurfacePapa
    val borderTint = if (isPunya) BorderPunya else BorderPapa
    val visualTheme = if (isPunya) WearVisualTheme.PUNYA else WearVisualTheme.PAPA

    BindRotaryFocusEffect(
        focusRequester = focusRequester,
        enabled = types.isNotEmpty(),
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
            SankalpaThemedBackground(theme = visualTheme)

            if (types.isEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = "No active ${if (isPunya) "Punya" else "Papa"} types enabled.",
                        color = TextSecondary,
                        fontSize = 11.sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(14.dp))
                            .background(surfaceTint)
                            .border(1.dp, borderTint, RoundedCornerShape(14.dp))
                            .clickable { onBack() }
                            .padding(horizontal = 14.dp, vertical = 6.dp)
                    ) {
                        Text(text = "BACK", color = TextPrimary, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    }
                }
            } else {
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
                        .focusable(),
                    state = listState,
                    contentPadding = PaddingValues(top = 20.dp, bottom = 28.dp, start = 10.dp, end = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    item {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.padding(bottom = 4.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(24.dp)
                                    .clip(CircleShape)
                                    .background(surfaceTint)
                                    .border(1.dp, borderTint, CircleShape)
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

                            Column {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    if (isPunya) {
                                        PunyaDharmaSymbol(modifier = Modifier.size(12.dp), color = themeColor)
                                    } else {
                                        PapaTrishulaSymbol(modifier = Modifier.size(12.dp), color = themeColor)
                                    }
                                    Text(
                                        text = if (isPunya) "SELECT PUNYA" else "SELECT PAPA",
                                        color = themeColor,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        letterSpacing = 1.sp
                                    )
                                }
                                if (isFallbackConfig) {
                                    Text(
                                        text = "Watch default rules",
                                        color = TextMuted,
                                        fontSize = 8.sp
                                    )
                                }
                            }
                        }
                    }

                    items(types, key = { it.id }) { item ->
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(surfaceTint)
                                .border(1.dp, borderTint, RoundedCornerShape(16.dp))
                                .clickable { onSelectType(item) }
                                .padding(horizontal = 12.dp, vertical = 8.dp)
                        ) {
                            Column {
                                Text(
                                    text = item.name,
                                    color = TextPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                val subtitle = when (item.calculationMethod) {
                                    "duration" -> "${item.intervalStep}m base · ${item.pointsPerInterval.toInt()} Karma"
                                    "repetition" -> "${item.intervalStep} reps · ${item.pointsPerInterval.toInt()} Karma"
                                    "fixed", "fixed_cost" -> "Flat ${item.fixedPoints.toInt()} Karma"
                                    "per_unit" -> "${item.pointsPerInterval.toInt()} Karma / ${item.unitName}"
                                    "per_interval" -> "${item.intervalStep}m base · ${item.pointsPerInterval.toInt()} Karma"
                                    "per_quantity" -> "${item.intervalStep} ${item.unitName} · ${item.pointsPerInterval.toInt()} Karma"
                                    else -> item.unitName
                                }
                                Text(
                                    text = subtitle,
                                    color = TextSecondary,
                                    fontSize = 9.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
