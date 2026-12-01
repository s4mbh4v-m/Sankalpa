package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.ConnectionState
import com.sankalpa.personal.wear.data.WatchDiagnostics
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ConnectionScreen(
    state: ConnectionState,
    diagnostics: WatchDiagnostics,
    onRefresh: () -> Unit,
    onProceed: () -> Unit,
    onOpenDiagnostics: () -> Unit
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
                text = "SANKALPA",
                color = GoldPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 2.sp
            )

            Spacer(modifier = Modifier.height(4.dp))

            when (state) {
                ConnectionState.CHECKING -> {
                    CircularProgressIndicator(
                        modifier = Modifier.size(24.dp),
                        indicatorColor = GoldPrimary,
                        strokeWidth = 2.dp
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "Checking phone...",
                        color = TextSecondary,
                        fontSize = 11.sp,
                        textAlign = TextAlign.Center
                    )
                }

                ConnectionState.DISCONNECTED -> {
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = "Disconnected",
                        tint = CrimsonBright,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "Phone Not Found",
                        color = TextPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    // Show actual diagnostic error message instead of generic text
                    val errorDetail = diagnostics.lastErrorMessage ?: "Connect Bluetooth to phone"
                    Text(
                        text = errorDetail,
                        color = TextMuted,
                        fontSize = 9.sp,
                        textAlign = TextAlign.Center,
                        maxLines = 2
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        CompactButton(
                            onClick = onRefresh,
                            colors = ButtonDefaults.secondaryButtonColors()
                        ) {
                            Icon(imageVector = Icons.Default.Refresh, contentDescription = "Retry", modifier = Modifier.size(14.dp))
                        }
                        CompactButton(
                            onClick = onOpenDiagnostics,
                            colors = ButtonDefaults.secondaryButtonColors()
                        ) {
                            Icon(imageVector = Icons.Default.Info, contentDescription = "Diagnostics", modifier = Modifier.size(14.dp))
                        }
                    }
                }

                ConnectionState.PHONE_INACTIVE -> {
                    Icon(
                        imageVector = Icons.Default.PhoneAndroid,
                        contentDescription = "Open App",
                        tint = WarningAmber,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "Open Phone App",
                        color = TextPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = if (diagnostics.targetNodeName != null) {
                            "Paired with ${diagnostics.targetNodeName}"
                        } else {
                            "Launch SANKALPA on phone"
                        },
                        color = TextSecondary,
                        fontSize = 9.sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        CompactButton(
                            onClick = onRefresh,
                            colors = ButtonDefaults.secondaryButtonColors()
                        ) {
                            Icon(imageVector = Icons.Default.Refresh, contentDescription = "Retry", modifier = Modifier.size(14.dp))
                        }
                        CompactButton(
                            onClick = onOpenDiagnostics,
                            colors = ButtonDefaults.secondaryButtonColors()
                        ) {
                            Icon(imageVector = Icons.Default.Info, contentDescription = "Diagnostics", modifier = Modifier.size(14.dp))
                        }
                    }
                }

                ConnectionState.READY -> {
                    Text(
                        text = "• Connected •",
                        color = SuccessGreen,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                    if (diagnostics.targetNodeName != null) {
                        Text(
                            text = diagnostics.targetNodeName,
                            color = TextMuted,
                            fontSize = 9.sp
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    Button(
                        onClick = onProceed,
                        modifier = Modifier
                            .fillMaxWidth(0.85f)
                            .height(38.dp),
                        colors = ButtonDefaults.primaryButtonColors(
                            backgroundColor = GoldPrimary,
                            contentColor = BackgroundDark
                        )
                    ) {
                        Text(
                            text = "QUICK ENTRY",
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
