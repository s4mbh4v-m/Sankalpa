package com.sankalpa.personal.wear.presentation.input

import android.view.ViewTreeObserver
import androidx.compose.runtime.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.LocalView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.delay

/**
 * Ensures reliable rotary bezel focus inside Wear OS SwipeDismissableNavHost destinations:
 * - Waits until the composable is placed (`isPlaced == true`) and active (`enabled == true`)
 * - Re-requests focus after frame settlement (retried cleanly if navigation transition is in flight)
 * - Re-requests focus on ON_RESUME and window focus regain
 * - Ensures the host ComposeView is focusable in touch mode so Galaxy Watch bezel events reach it
 */
@Composable
fun BindRotaryFocusEffect(
    focusRequester: FocusRequester,
    enabled: Boolean,
    isPlaced: Boolean,
    hasFocus: Boolean
) {
    val view = LocalView.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var focusTrigger by remember { mutableIntStateOf(0) }

    DisposableEffect(view, lifecycleOwner) {
        view.isFocusableInTouchMode = true

        val lifecycleObserver = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                focusTrigger++
            }
        }
        lifecycleOwner.lifecycle.addObserver(lifecycleObserver)

        val windowFocusListener = ViewTreeObserver.OnWindowFocusChangeListener { hasWindowFocus ->
            if (hasWindowFocus) {
                focusTrigger++
            }
        }
        view.viewTreeObserver.addOnWindowFocusChangeListener(windowFocusListener)

        onDispose {
            lifecycleOwner.lifecycle.removeObserver(lifecycleObserver)
            if (view.viewTreeObserver.isAlive) {
                view.viewTreeObserver.removeOnWindowFocusChangeListener(windowFocusListener)
            }
        }
    }

    LaunchedEffect(enabled, isPlaced, hasFocus, focusTrigger) {
        if (!enabled || !isPlaced || hasFocus) return@LaunchedEffect

        if (!view.hasFocus()) {
            view.requestFocus()
        }

        for (attempt in 0 until 8) {
            withFrameNanos { }
            runCatching { focusRequester.requestFocus() }
            delay(24L)
        }
    }
}
