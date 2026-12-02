package com.sankalpa.personal.wear.data

import android.util.Log
import com.google.android.gms.wearable.CapabilityInfo
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService

/**
 * Background WearableListenerService on the Wear OS watch.
 * Handles incoming replies, DataClient config/reconciliation updates pushed from the phone,
 * and automatic outbox sync triggers whenever the phone reconnects.
 */
class SankalpaWatchWearableListenerService : WearableListenerService() {
    private val TAG = "SankalpaWatchListener"

    override fun onMessageReceived(messageEvent: MessageEvent) {
        val path = messageEvent.path
        val rawData = messageEvent.data ?: return
        Log.d(TAG, "Received message on $path from ${messageEvent.sourceNodeId}")
        WearDataLayerClient.dispatchIncomingMessage(path, rawData)
    }

    override fun onDataChanged(dataEvents: DataEventBuffer) {
        try {
            val manager = WatchSyncManager.getInstance(applicationContext)
            for (event in dataEvents) {
                if (event.type != DataEvent.TYPE_CHANGED) continue
                val path = event.dataItem.uri.path ?: continue
                val dataMap = DataMapItem.fromDataItem(event.dataItem).dataMap

                when (path) {
                    "/sankalpa/config" -> {
                        val configJson = dataMap.getString("configJson")
                        val configVersion = dataMap.getString("configVersion") ?: "v1"
                        if (!configJson.isNullOrEmpty()) {
                            Log.i(TAG, "Applying updated WatchConfig ($configVersion) from DataClient")
                            manager.applyConfigDataJson(configVersion, configJson)
                        }
                    }
                    "/sankalpa/ledger_ack" -> {
                        val ackJson = dataMap.getString("ackJson")
                        if (!ackJson.isNullOrEmpty()) {
                            Log.i(TAG, "Applying ledger reconciliation receipt from DataClient")
                            manager.applyLedgerAckJson(ackJson)
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error handling DataClient update", e)
        } finally {
            dataEvents.release()
        }
    }

    override fun onCapabilityChanged(capabilityInfo: CapabilityInfo) {
        if (capabilityInfo.name == WearDataLayerClient.PHONE_CAPABILITY &&
            capabilityInfo.nodes.isNotEmpty()
        ) {
            Log.i(TAG, "Phone capability became reachable; triggering background sync")
            WatchSyncManager.getInstance(applicationContext).triggerBackgroundSync("phone_reconnected")
        }
    }
}
