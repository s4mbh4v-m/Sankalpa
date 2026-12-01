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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.PositionIndicator
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.ScalingLazyColumn
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.items
import androidx.wear.compose.material.rememberScalingLazyListState
import com.sankalpa.personal.wear.data.EntryMode
import com.sankalpa.personal.wear.data.WatchTypeItem
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun TypeSelectionScreen(
    mode: EntryMode,
    types: List<WatchTypeItem>,
    onSelectType: (WatchTypeItem) -> Unit
) {
    val listState = rememberScalingLazyListState()
    val isPunya = mode == EntryMode.PUNYA
    val themeColor = if (isPunya) GoldPrimary else CrimsonBright

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark),
        positionIndicator = {
            PositionIndicator(scalingLazyListState = listState)
        }
    ) {
        if (types.isEmpty()) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "No active ${if (isPunya) "Punya" else "Papa"} types configured on phone.",
                    color = TextSecondary,
                    fontSize = 11.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(16.dp)
                )
            }
        } else {
            ScalingLazyColumn(
                modifier = Modifier.fillMaxSize(),
                state = listState,
                contentPadding = PaddingValues(top = 28.dp, bottom = 28.dp, start = 10.dp, end = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                item {
                    Text(
                        text = if (isPunya) "SELECT PUNYA" else "SELECT PAPA",
                        color = themeColor,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.sp,
                        modifier = Modifier.padding(bottom = 4.dp)
                    )
                }

                items(types) { item ->
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(16.dp))
                            .background(SurfaceDark)
                            .border(1.dp, CardBorder, RoundedCornerShape(16.dp))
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
                                "duration" -> "${item.intervalStep}m intervals"
                                "repetition" -> "${item.intervalStep} reps intervals"
                                "fixed", "fixed_cost" -> "Flat ${item.fixedPoints.toInt()} Karma"
                                "per_unit" -> "per ${item.unitName}"
                                "per_interval" -> "${item.intervalStep}m intervals"
                                else -> item.unitName
                            }
                            Text(
                                text = subtitle,
                                color = TextSecondary,
                                fontSize = 10.sp
                            )
                        }
                    }
                }
            }
        }
    }
}
