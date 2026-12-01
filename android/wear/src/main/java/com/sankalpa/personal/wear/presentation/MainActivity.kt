package com.sankalpa.personal.wear.presentation

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import com.sankalpa.personal.wear.data.*
import com.sankalpa.personal.wear.presentation.screens.*
import com.sankalpa.personal.wear.presentation.theme.SankalpaWearTheme
import kotlinx.coroutines.launch
import java.util.UUID

enum class WearScreen {
    CONNECTION,
    DIAGNOSTICS,
    MODE_SELECT,
    TYPE_SELECT,
    PARAMETER_INPUT,
    CONFIRMATION,
    RESULT
}

class MainActivity : ComponentActivity() {
    private lateinit var dataLayerClient: WearDataLayerClient

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        dataLayerClient = WearDataLayerClient(applicationContext)

        setContent {
            SankalpaWearTheme {
                WearApp(dataLayerClient)
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        dataLayerClient.release()
    }
}

@Composable
fun WearApp(client: WearDataLayerClient) {
    val coroutineScope = rememberCoroutineScope()

    var currentScreen by remember { mutableStateOf(WearScreen.CONNECTION) }
    var connectionState by remember { mutableStateOf(ConnectionState.CHECKING) }
    var diagnostics by remember { mutableStateOf(client.currentDiagnostics) }
    var watchConfig by remember { mutableStateOf<WatchConfig?>(null) }
    var selectedMode by remember { mutableStateOf<EntryMode?>(null) }
    var selectedType by remember { mutableStateOf<WatchTypeItem?>(null) }
    var enteredValue by remember { mutableStateOf(1) }
    var currentRequestId by remember { mutableStateOf("") }
    var isSubmitting by remember { mutableStateOf(false) }
    var submissionResult by remember { mutableStateOf<SubmissionResult?>(null) }

    fun refreshConnectionAndConfig() {
        connectionState = ConnectionState.CHECKING
        coroutineScope.launch {
            val diag = client.runDiagnostics()
            diagnostics = diag
            val status = client.checkConnectionStatus()
            connectionState = status
            diagnostics = client.currentDiagnostics
            if (status == ConnectionState.READY) {
                val cfg = client.fetchConfigs()
                if (cfg != null) {
                    watchConfig = cfg
                }
            }
        }
    }

    LaunchedEffect(Unit) {
        refreshConnectionAndConfig()
    }

    when (currentScreen) {
        WearScreen.CONNECTION -> {
            ConnectionScreen(
                state = connectionState,
                diagnostics = diagnostics,
                onRefresh = { refreshConnectionAndConfig() },
                onProceed = {
                    if (watchConfig == null) {
                        coroutineScope.launch {
                            val cfg = client.fetchConfigs()
                            if (cfg != null) {
                                watchConfig = cfg
                            }
                            currentScreen = WearScreen.MODE_SELECT
                        }
                    } else {
                        currentScreen = WearScreen.MODE_SELECT
                    }
                },
                onOpenDiagnostics = {
                    coroutineScope.launch {
                        diagnostics = client.runDiagnostics()
                        currentScreen = WearScreen.DIAGNOSTICS
                    }
                }
            )
        }

        WearScreen.DIAGNOSTICS -> {
            DiagnosticScreen(
                diagnostics = diagnostics,
                onRefresh = {
                    coroutineScope.launch {
                        diagnostics = client.runDiagnostics()
                        val status = client.checkConnectionStatus()
                        connectionState = status
                    }
                },
                onBack = {
                    currentScreen = WearScreen.CONNECTION
                }
            )
        }

        WearScreen.MODE_SELECT -> {
            ModeSelectionScreen(
                onSelectMode = { mode ->
                    selectedMode = mode
                    currentScreen = WearScreen.TYPE_SELECT
                }
            )
        }

        WearScreen.TYPE_SELECT -> {
            val mode = selectedMode ?: EntryMode.PUNYA
            val types = if (mode == EntryMode.PUNYA) {
                watchConfig?.punyaTypes ?: emptyList()
            } else {
                watchConfig?.papaTypes ?: emptyList()
            }

            TypeSelectionScreen(
                mode = mode,
                types = types,
                onSelectType = { item ->
                    selectedType = item
                    currentScreen = WearScreen.PARAMETER_INPUT
                }
            )
        }

        WearScreen.PARAMETER_INPUT -> {
            val item = selectedType
            if (item == null) {
                currentScreen = WearScreen.MODE_SELECT
            } else {
                ParameterInputScreen(
                    item = item,
                    onValueConfirmed = { value ->
                        enteredValue = value
                        currentRequestId = UUID.randomUUID().toString()
                        currentScreen = WearScreen.CONFIRMATION
                    }
                )
            }
        }

        WearScreen.CONFIRMATION -> {
            val item = selectedType
            if (item == null) {
                currentScreen = WearScreen.MODE_SELECT
            } else {
                ConfirmationScreen(
                    item = item,
                    value = enteredValue,
                    isSubmitting = isSubmitting,
                    onSubmit = {
                        isSubmitting = true
                        coroutineScope.launch {
                            val result = client.submitEntry(
                                clientRequestId = currentRequestId,
                                item = item,
                                value = enteredValue,
                                configVersion = watchConfig?.configVersion ?: "v1"
                            )
                            isSubmitting = false
                            submissionResult = result
                            currentScreen = WearScreen.RESULT
                        }
                    },
                    onBack = {
                        currentScreen = WearScreen.PARAMETER_INPUT
                    }
                )
            }
        }

        WearScreen.RESULT -> {
            val result = submissionResult
            if (result == null) {
                currentScreen = WearScreen.CONNECTION
            } else {
                ResultScreen(
                    result = result,
                    onDone = {
                        selectedMode = null
                        selectedType = null
                        enteredValue = 1
                        currentRequestId = ""
                        submissionResult = null
                        currentScreen = WearScreen.CONNECTION
                        refreshConnectionAndConfig()
                    },
                    onRetry = {
                        val item = selectedType
                        if (item != null && currentRequestId.isNotEmpty()) {
                            isSubmitting = true
                            coroutineScope.launch {
                                // Reuse the exact same clientRequestId to guarantee phone-side idempotency!
                                val retryResult = client.submitEntry(
                                    clientRequestId = currentRequestId,
                                    item = item,
                                    value = enteredValue,
                                    configVersion = watchConfig?.configVersion ?: "v1"
                                )
                                isSubmitting = false
                                submissionResult = retryResult
                            }
                        }
                    }
                )
            }
        }
    }
}
