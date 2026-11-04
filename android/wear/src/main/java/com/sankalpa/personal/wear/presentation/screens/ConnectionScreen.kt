package com.sankalpa.personal.wear.presentation.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.*
import com.sankalpa.personal.wear.data.ConnectionState
import com.sankalpa.personal.wear.presentation.theme.*

@Composable
fun ConnectionScreen(
    state: ConnectionState,
    onRefresh: () -> Unit,
    onProceed: () -> Unit
) {
    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(BackgroundDark)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = "SANKALPA",
                color = GoldPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 2.sp
            )

            Spacer(modifier = Modifier.height(6.dp))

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
                        modifier = Modifier.size(22.dp)
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Phone Not Found",
                        color = TextPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = "Connect Bluetooth to phone",
                        color = TextMuted,
                        fontSize = 10.sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    CompactButton(
                        onClick = onRefresh,
                        colors = ButtonDefaults.secondaryButtonColors()
                    ) {
                        Icon(imageVector = Icons.Default.Refresh, contentDescription = "Retry", modifier = Modifier.size(16.dp))
                    }
                }

                ConnectionState.PHONE_INACTIVE -> {
                    Icon(
                        imageVector = Icons.Default.PhoneAndroid,
                        contentDescription = "Open App",
                        tint = WarningAmber,
                        modifier = Modifier.size(22.dp)
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Open Phone App",
                        color = TextPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = "Launch SANKALPA on phone",
                        color = TextSecondary,
                        fontSize = 10.sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    CompactButton(
                        onClick = onRefresh,
                        colors = ButtonDefaults.secondaryButtonColors()
                    ) {
                        Icon(imageVector = Icons.Default.Refresh, contentDescription = "Retry", modifier = Modifier.size(16.dp))
                    }
                }

                ConnectionState.READY -> {
                    Text(
                        text = "• Connected •",
                        color = SuccessGreen,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Button(
                        onClick = onProceed,
                        modifier = Modifier
                            .fillMaxWidth(0.85f)
                            .height(40.dp),
                        colors = ButtonDefaults.primaryButtonColors(
                            backgroundColor = GoldPrimary,
                            contentColor = BackgroundDark
                        )
                    ) {
                        Text(
                            text = "QUICK ENTRY",
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = BackgroundDark
                        )
                    }
                }
            }
        }
    }
}
