package com.sankalpa.personal.wear.presentation.theme

import androidx.compose.runtime.Composable
import androidx.wear.compose.material.Colors
import androidx.wear.compose.material.MaterialTheme

val SankalpaColorPalette = Colors(
    primary = GoldPrimary,
    primaryVariant = GoldBronze,
    secondary = CrimsonPrimary,
    secondaryVariant = CrimsonDark,
    background = BackgroundDark,
    surface = SurfaceDark,
    error = CrimsonBright,
    onPrimary = BackgroundDark,
    onSecondary = TextPrimary,
    onBackground = TextPrimary,
    onSurface = TextPrimary,
    onError = TextPrimary
)

@Composable
fun SankalpaWearTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colors = SankalpaColorPalette,
        content = content
    )
}
