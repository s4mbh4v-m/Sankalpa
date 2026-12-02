package com.sankalpa.personal.wear.presentation

import android.os.Bundle
import android.view.InputDevice
import android.view.MotionEvent
import android.view.ViewConfiguration
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.core.view.ViewConfigurationCompat
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import com.sankalpa.personal.wear.data.*
import com.sankalpa.personal.wear.presentation.screens.*
import com.sankalpa.personal.wear.presentation.theme.SankalpaWearTheme
import kotlinx.coroutines.launch

class RotaryFallbackDispatcher {
    var activeHandler: ((verticalScrollPixels: Float, eventTimeMs: Long) -> Boolean)? = null
}

val LocalRotaryFallbackDispatcher = staticCompositionLocalOf<RotaryFallbackDispatcher?> { null }

class MainActivity : ComponentActivity() {
    private lateinit var syncManager: WatchSyncManager
    private val rotaryFallbackDispatcher = RotaryFallbackDispatcher()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        syncManager = WatchSyncManager.getInstance(applicationContext)

        setContent {
            CompositionLocalProvider(LocalRotaryFallbackDispatcher provides rotaryFallbackDispatcher) {
                SankalpaWearTheme {
                    WearApp(syncManager)
                }
            }
        }
    }

    override fun dispatchGenericMotionEvent(ev: MotionEvent): Boolean {
        if (super.dispatchGenericMotionEvent(ev)) {
            return true
        }
        if (ev.action == MotionEvent.ACTION_SCROLL && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
            val handler = rotaryFallbackDispatcher.activeHandler
            if (handler != null) {
                val axisScroll = ev.getAxisValue(MotionEvent.AXIS_SCROLL)
                if (axisScroll != 0f) {
                    val scrollFactor = ViewConfigurationCompat.getScaledVerticalScrollFactor(
                        ViewConfiguration.get(this),
                        this
                    )
                    val verticalScrollPixels = -axisScroll * scrollFactor
                    if (handler(verticalScrollPixels, ev.eventTime)) {
                        return true
                    }
                }
            }
        }
        return false
    }

    override fun onResume() {
        super.onResume()
        syncManager.triggerBackgroundSync("activity_resumed")
    }
}

private object WearRoutes {
    const val HOME = "home"
    const val TYPE_SELECT = "type_select"
    const val PARAMETER_INPUT = "parameter_input"
    const val CONFIRMATION = "confirmation"
    const val RESULT = "result"
    const val SYNC_QUEUE = "sync_queue"
    const val DIAGNOSTICS = "diagnostics"
}

@Composable
fun WearApp(syncManager: WatchSyncManager) {
    val navController = rememberSwipeDismissableNavController()
    val coroutineScope = rememberCoroutineScope()

    val watchConfig by syncManager.watchConfig.collectAsState()
    val recentEntries by syncManager.recentEntries.collectAsState()
    val pendingCount by syncManager.pendingCount.collectAsState()
    val isSyncing by syncManager.isSyncing.collectAsState()
    val connectionState by syncManager.connectionState.collectAsState()
    val diagnostics by syncManager.diagnostics.collectAsState()
    val lastSyncAt by syncManager.lastSyncAt.collectAsState()
    val lastKnownBalance by syncManager.lastKnownBalance.collectAsState()
    val syncLogs by syncManager.syncLogs.collectAsState()

    var selectedMode by remember { mutableStateOf<EntryMode?>(null) }
    var selectedType by remember { mutableStateOf<WatchTypeItem?>(null) }
    var draftQuantity by remember { mutableDoubleStateOf(1.0) }
    var draftIntensity by remember { mutableStateOf("moderate") }
    var isSavingEntry by remember { mutableStateOf(false) }
    var lastSavedClientRequestId by remember { mutableStateOf<String?>(null) }

    fun discardDraftAndReturnHome() {
        selectedMode = null
        selectedType = null
        draftQuantity = 1.0
        draftIntensity = "moderate"
        lastSavedClientRequestId = null
        navController.popBackStack(WearRoutes.HOME, inclusive = false)
    }

    SwipeDismissableNavHost(
        navController = navController,
        startDestination = WearRoutes.HOME
    ) {
        composable(WearRoutes.HOME) {
            ModeSelectionScreen(
                connectionState = connectionState,
                pendingCount = pendingCount,
                isSyncing = isSyncing,
                lastKnownBalance = lastKnownBalance,
                onSelectMode = { mode ->
                    selectedMode = mode
                    selectedType = null
                    navController.navigate(WearRoutes.TYPE_SELECT)
                },
                onOpenQueue = {
                    navController.navigate(WearRoutes.SYNC_QUEUE)
                },
                onOpenDiagnostics = {
                    syncManager.triggerBackgroundSync("diagnostics_open")
                    navController.navigate(WearRoutes.DIAGNOSTICS)
                }
            )
        }

        composable(WearRoutes.TYPE_SELECT) {
            val mode = selectedMode ?: EntryMode.PUNYA
            val types = if (mode == EntryMode.PUNYA) {
                watchConfig.punyaTypes
            } else {
                watchConfig.papaTypes
            }

            TypeSelectionScreen(
                mode = mode,
                types = types,
                isFallbackConfig = watchConfig.isFallbackDefault,
                onSelectType = { item ->
                    selectedType = item
                    draftQuantity = item.defaultInitialQuantity()
                    draftIntensity = "moderate"
                    if (item.isFixedMethod()) {
                        // Fixed items bypass parameter input so Back from Confirm goes cleanly to Type Select
                        navController.navigate(WearRoutes.CONFIRMATION)
                    } else {
                        navController.navigate(WearRoutes.PARAMETER_INPUT)
                    }
                },
                onBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(WearRoutes.PARAMETER_INPUT) {
            val item = selectedType
            if (item == null) {
                LaunchedEffect(Unit) { discardDraftAndReturnHome() }
            } else {
                ParameterInputScreen(
                    item = item,
                    watchConfig = watchConfig,
                    initialQuantity = draftQuantity,
                    initialIntensity = draftIntensity,
                    onValueConfirmed = { qty, intensity ->
                        draftQuantity = qty
                        draftIntensity = intensity
                        navController.navigate(WearRoutes.CONFIRMATION)
                    },
                    onBack = {
                        // Preserve nothing from abandoned input step? Wait: keeps draftQuantity if re-selecting same type
                        navController.popBackStack()
                    },
                    onCancel = {
                        discardDraftAndReturnHome()
                    }
                )
            }
        }

        composable(WearRoutes.CONFIRMATION) {
            val item = selectedType
            if (item == null) {
                LaunchedEffect(Unit) { discardDraftAndReturnHome() }
            } else {
                ConfirmationScreen(
                    item = item,
                    quantity = draftQuantity,
                    intensity = if (item.hasIntensityMultiplier) draftIntensity else null,
                    watchConfig = watchConfig,
                    connectionState = connectionState,
                    isSubmitting = isSavingEntry,
                    onSubmit = {
                        if (!isSavingEntry) {
                            isSavingEntry = true
                            coroutineScope.launch {
                                val saved = syncManager.saveEntryLocallyAndTriggerSync(
                                    item = item,
                                    quantity = draftQuantity,
                                    intensity = if (item.hasIntensityMultiplier) draftIntensity else null
                                )
                                lastSavedClientRequestId = saved.clientRequestId
                                isSavingEntry = false
                                navController.navigate(WearRoutes.RESULT) {
                                    popUpTo(WearRoutes.HOME) { inclusive = false }
                                }
                            }
                        }
                    },
                    onBack = {
                        // Preserves draftQuantity & draftIntensity when returning to ParameterInputScreen
                        navController.popBackStack()
                    },
                    onCancel = {
                        discardDraftAndReturnHome()
                    }
                )
            }
        }

        composable(WearRoutes.RESULT) {
            val entry = recentEntries.firstOrNull { it.clientRequestId == lastSavedClientRequestId }
            if (entry == null) {
                LaunchedEffect(Unit) { discardDraftAndReturnHome() }
            } else {
                ResultScreen(
                    entry = entry,
                    lastKnownBalance = lastKnownBalance,
                    onDone = {
                        discardDraftAndReturnHome()
                    },
                    onOpenQueue = {
                        navController.navigate(WearRoutes.SYNC_QUEUE)
                    },
                    onRetryRejected = {
                        syncManager.retryRejectedEntry(entry.clientRequestId)
                    }
                )
            }
        }

        composable(WearRoutes.SYNC_QUEUE) {
            SyncQueueScreen(
                entries = recentEntries,
                pendingCount = pendingCount,
                isSyncing = isSyncing,
                connectionState = connectionState,
                lastSyncAt = lastSyncAt,
                onSyncNow = {
                    syncManager.triggerBackgroundSync("manual_queue_sync")
                },
                onRetryEntry = { clientReqId ->
                    syncManager.retryRejectedEntry(clientReqId)
                },
                onBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(WearRoutes.DIAGNOSTICS) {
            DiagnosticScreen(
                diagnostics = diagnostics,
                connectionState = connectionState,
                configVersion = watchConfig.configVersion,
                syncLogs = syncLogs,
                onRefresh = {
                    syncManager.triggerBackgroundSync("manual_diag_refresh")
                },
                onBack = {
                    navController.popBackStack()
                }
            )
        }
    }
}
