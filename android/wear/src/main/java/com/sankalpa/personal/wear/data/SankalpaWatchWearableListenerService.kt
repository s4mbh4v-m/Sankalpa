package com.sankalpa.personal.wear.data

import android.util.Log
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService

class SankalpaWatchWearableListenerService : WearableListenerService() {
    private val TAG = "SankalpaWatchListener"

    override fun onMessageReceived(messageEvent: MessageEvent) {
        val path = messageEvent.path
        val rawData = messageEvent.data ?: return
        Log.d(TAG, "WearableListenerService received message on $path from ${messageEvent.sourceNodeId}")
        WearDataLayerClient.dispatchIncomingMessage(path, rawData)
    }
}
