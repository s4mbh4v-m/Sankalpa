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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import com.sankalpa.personal.wear.data.EntryMode
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ModeSelectionScreen(
    onSelectMode: (EntryMode) -> Unit
) {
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
                text = "CHOOSE REALM",
                color = TextSecondary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium,
                letterSpacing = 1.sp
            )

            Spacer(modifier = Modifier.height(8.dp))

            // PUNYA CARD
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.9f)
                    .height(52.dp)
                    .clip(RoundedCornerShape(26.dp))
                    .background(SurfaceDark)
                    .border(1.5.dp, GoldPrimary, RoundedCornerShape(26.dp))
                    .clickable { onSelectMode(EntryMode.PUNYA) },
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "+ PUNYA",
                        color = GoldPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.5.sp
                    )
                    Text(
                        text = "Virtuous Action",
                        color = GoldLight,
                        fontSize = 9.sp
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            // PAPA CARD
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.9f)
                    .height(52.dp)
                    .clip(RoundedCornerShape(26.dp))
                    .background(SurfaceDark)
                    .border(1.5.dp, CrimsonBright, RoundedCornerShape(26.dp))
                    .clickable { onSelectMode(EntryMode.PAPA) },
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "- PAPA",
                        color = CrimsonBright,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.5.sp
                    )
                    Text(
                        text = "Shadow Ledger",
                        color = TextSecondary,
                        fontSize = 9.sp
                    )
                }
            }
        }
    }
}
