package com.example.motorboy.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

val RacingRed = Color(0xFFFF1E1E)
val RacingRedDark = Color(0xFFD91212)
val NeonYellow = Color(0xFFFFD400)
val NeonGreen = Color(0xFF00E676)
val ElectricBlue = Color(0xFF00B0FF)

val GarageBgDark = Color(0xFF0B0E14)
val GarageSurfaceDark = Color(0xFF13171F)
val GarageSurface2Dark = Color(0xFF1C222D)
val GarageSurface3Dark = Color(0xFF252D3C)
val GarageBorderDark = Color(0xFF1E293B)
val TextPrimaryDark = Color(0xFFFFFFFF)
val TextSecondaryDark = Color(0xFF94A3B8)
val TextMutedDark = Color(0xFF64748B)

// High Contrast / Light Palette
val GarageBgLight = Color(0xFFF8FAFC)
val GarageSurfaceLight = Color(0xFFFFFFFF)
val GarageSurface2Light = Color(0xFFF1F5F9)
val GarageSurface3Light = Color(0xFFE2E8F0)
val GarageBorderLight = Color(0xFFCBD5E1)
val TextPrimaryLight = Color(0xFF0F172A)
val TextSecondaryLight = Color(0xFF475569)

private val DarkColorScheme = darkColorScheme(
    primary = RacingRed,
    onPrimary = Color.White,
    primaryContainer = GarageSurface3Dark,
    onPrimaryContainer = RacingRed,
    secondary = NeonYellow,
    onSecondary = Color.Black,
    secondaryContainer = GarageSurface2Dark,
    onSecondaryContainer = NeonYellow,
    tertiary = NeonGreen,
    onTertiary = Color.Black,
    background = GarageBgDark,
    onBackground = TextPrimaryDark,
    surface = GarageSurfaceDark,
    onSurface = TextPrimaryDark,
    surfaceVariant = GarageSurface2Dark,
    onSurfaceVariant = TextSecondaryDark,
    outline = GarageBorderDark,
    error = RacingRed
)

private val LightColorScheme = lightColorScheme(
    primary = RacingRed,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFFFEAEA),
    onPrimaryContainer = RacingRedDark,
    secondary = Color(0xFFD97706),
    onSecondary = Color.White,
    secondaryContainer = GarageSurface2Light,
    onSecondaryContainer = Color(0xFF92400E),
    tertiary = Color(0xFF059669),
    onTertiary = Color.White,
    background = GarageBgLight,
    onBackground = TextPrimaryLight,
    surface = GarageSurfaceLight,
    onSurface = TextPrimaryLight,
    surfaceVariant = GarageSurface2Light,
    onSurfaceVariant = TextSecondaryLight,
    outline = GarageBorderLight,
    error = RacingRedDark
)

@Composable
fun MotorBoyTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as Activity).window
            window.statusBarColor = colorScheme.background.toArgb()
            window.navigationBarColor = colorScheme.background.toArgb()
            WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars = !darkTheme
            WindowCompat.getInsetsController(window, view).isAppearanceLightNavigationBars = !darkTheme
        }
    }

    MaterialTheme(
        colorScheme = colorScheme,
        content = content
    )
}
