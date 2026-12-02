package com.sankalpa.personal.wear

import com.sankalpa.personal.wear.data.LocalWatchEntry
import com.sankalpa.personal.wear.data.NodeInfo
import com.sankalpa.personal.wear.data.SyncStage
import com.sankalpa.personal.wear.data.SyncStatus
import com.sankalpa.personal.wear.data.WatchConfig
import com.sankalpa.personal.wear.data.WatchKarmaEstimator
import com.sankalpa.personal.wear.data.WearDataLayerClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WatchSyncAndConfigTest {

    @Test
    fun wearProtocolConstantsMatchPhoneServiceContract() {
        assertEquals("sankalpa_phone_service", WearDataLayerClient.PHONE_CAPABILITY)
        assertEquals("/sankalpa/ping", WearDataLayerClient.PATH_PING)
        assertEquals("/sankalpa/get_configs", WearDataLayerClient.PATH_GET_CONFIGS)
        assertEquals("/sankalpa/create_entry", WearDataLayerClient.PATH_CREATE_ENTRY)
        assertEquals("/sankalpa/reconcile_status", WearDataLayerClient.PATH_RECONCILE_STATUS)
        assertEquals("/sankalpa/config", WearDataLayerClient.DATA_PATH_CONFIG)
        assertEquals("/sankalpa/ledger_ack", WearDataLayerClient.DATA_PATH_LEDGER_ACK)
    }

    @Test
    fun selectPreferredPhoneNodePrioritizesNearbyCapabilityThenConnectedFallback() {
        val farCap = NodeInfo(id = "cap-far", displayName = "Phone Far", isNearby = false)
        val nearCap = NodeInfo(id = "cap-near", displayName = "Phone Near", isNearby = true)
        val farConn = NodeInfo(id = "conn-far", displayName = "Conn Far", isNearby = false)
        val nearConn = NodeInfo(id = "conn-near", displayName = "Conn Near", isNearby = true)

        // Nearby capability wins over non-nearby capability and connected nodes
        val res1 = WearDataLayerClient.selectPreferredPhoneNode(
            capabilityNodes = listOf(farCap, nearCap),
            connectedNodes = listOf(nearConn)
        )
        assertEquals("cap-near", res1.first)
        assertEquals("CAPABILITY", res1.second)

        // Non-nearby capability still beats connectedNodes fallback
        val res2 = WearDataLayerClient.selectPreferredPhoneNode(
            capabilityNodes = listOf(farCap),
            connectedNodes = listOf(nearConn)
        )
        assertEquals("cap-far", res2.first)
        assertEquals("CAPABILITY", res2.second)

        // When capability isn't available, nearby connectedNode beats non-nearby connectedNode
        val res3 = WearDataLayerClient.selectPreferredPhoneNode(
            capabilityNodes = emptyList(),
            connectedNodes = listOf(farConn, nearConn)
        )
        assertEquals("conn-near", res3.first)
        assertEquals("CONNECTED_NODES", res3.second)

        // Empty lists resolve cleanly to NONE
        val res4 = WearDataLayerClient.selectPreferredPhoneNode(emptyList(), emptyList())
        assertNull(res4.first)
        assertEquals("NONE", res4.second)
    }

    @Test
    fun watchConfigFromJsonParsesPhonePayloadAndPreservesCustomRules() {
        val phonePayloadJson = """
            {
              "payload": {
                "configVersion": "v42",
                "punyaTypes": [
                  {
                    "id": "meditation_custom",
                    "name": "Deep Meditation",
                    "category": "mindfulness",
                    "iconName": "Heart",
                    "calculationMethod": "duration",
                    "durationIntervalMinutes": 20,
                    "pointsPerDurationInterval": 40,
                    "durationRounding": "proportional",
                    "hasIntensityMultiplier": true
                  }
                ],
                "papaTypes": [
                  {
                    "id": "sugar_custom",
                    "name": "Sugary Snack",
                    "category": "food",
                    "iconName": "ShoppingBag",
                    "unitName": "serving",
                    "chargingMethod": "per_unit",
                    "pointsPerUnit": 12,
                    "allowDecimals": true,
                    "maxQuantity": 20
                  }
                ],
                "intensityMultipliers": {
                  "low": 0.75,
                  "moderate": 1.0,
                  "high": 1.5,
                  "vigorous": 2.0
                },
                "bonusRules": {
                  "durationBonusThresholdMinutes": 30,
                  "durationBonusPoints": 15
                }
              }
            }
        """.trimIndent()

        val cfg = WatchConfig.fromJson(phonePayloadJson, isFallback = false)
        assertFalse(cfg.isFallbackDefault)
        assertEquals("v42", cfg.configVersion)

        val punyaItem = cfg.findItem(isPunya = true, typeId = "meditation_custom")
        assertNotNull(punyaItem)
        assertEquals(1440.0, punyaItem!!.effectiveMaxQuantity(), 0.001)

        // 40 mins at high intensity (1.5x) = (40/20)*40*1.5 = 120 + 15 bonus (>= 30m) = 135
        val est = WatchKarmaEstimator.estimateKarma(punyaItem, 40.0, cfg, "high")
        assertEquals(135.0, est, 0.001)

        val papaItem = cfg.findItem(isPunya = false, typeId = "sugar_custom")
        assertNotNull(papaItem)
        assertEquals(-18.0, WatchKarmaEstimator.estimateKarma(papaItem!!, 1.5, cfg, null), 0.001)
    }

    @Test
    fun localWatchEntryPreservesDisplayKarmaPriorityAndQuantityFormatting() {
        val pendingEntry = LocalWatchEntry(
            clientRequestId = "req-uuid-1",
            recordId = "rec-uuid-1",
            category = "punya",
            typeId = "running",
            typeName = "Running",
            calculationMethod = "duration",
            unitName = "min",
            quantityValue = 45.0,
            intensity = "moderate",
            configVersion = "v42",
            timestamp = "2026-12-02T08:00:00.000Z",
            createdAt = "2026-12-02T08:00:00.000Z",
            updatedAt = "2026-12-02T08:00:00.000Z",
            syncStatus = SyncStatus.PENDING,
            syncStage = SyncStage.WATCH_LOCAL,
            estimatedKarma = 100.0,
            authoritativeKarma = null
        )

        assertEquals(100.0, pendingEntry.displayKarma(), 0.001)
        assertEquals("45", pendingEntry.formattedQuantity())

        val syncedEntry = pendingEntry.copy(
            syncStatus = SyncStatus.SYNCED,
            syncStage = SyncStage.PHONE_LEDGER_COMMITTED,
            authoritativeKarma = 105.0,
            quantityValue = 1.5
        )
        assertEquals(105.0, syncedEntry.displayKarma(), 0.001)
        assertEquals("1.5", syncedEntry.formattedQuantity())
    }

    @Test
    fun estimateKarmaUpdatesAcrossAllIntensitiesAndFixedItems() {
        val cfg = WatchConfig.defaultFallback()
        val running = cfg.findItem(isPunya = true, typeId = "running")
        assertNotNull(running)
        assertTrue(running!!.hasIntensityMultiplier)

        val lowEst = WatchKarmaEstimator.estimateKarma(running, 30.0, cfg, "low")
        val medEst = WatchKarmaEstimator.estimateKarma(running, 30.0, cfg, "moderate")
        val highEst = WatchKarmaEstimator.estimateKarma(running, 30.0, cfg, "high")
        val vigEst = WatchKarmaEstimator.estimateKarma(running, 30.0, cfg, "vigorous")

        assertTrue(lowEst < medEst)
        assertTrue(medEst < highEst)
        assertTrue(highEst < vigEst)

        val meditation = cfg.findItem(isPunya = true, typeId = "meditation")
        assertNotNull(meditation)
        assertTrue(meditation!!.isFixedMethod())
        assertEquals(meditation.fixedPoints, WatchKarmaEstimator.estimateKarma(meditation, 1.0, cfg, null), 0.001)

        val coldPlunge = cfg.findItem(isPunya = true, typeId = "coldplunge")
        assertNotNull(coldPlunge)
        assertTrue(coldPlunge!!.isFixedMethod())
        assertEquals(coldPlunge.fixedPoints, WatchKarmaEstimator.estimateKarma(coldPlunge, 1.0, cfg, null), 0.001)
    }
}

