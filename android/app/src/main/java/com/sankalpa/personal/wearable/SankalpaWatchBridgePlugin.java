package com.sankalpa.personal.wearable;

import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.wearable.PutDataMapRequest;
import com.google.android.gms.wearable.PutDataRequest;
import com.google.android.gms.wearable.Wearable;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "SankalpaWatchBridge")
public class SankalpaWatchBridgePlugin extends Plugin {
    private static final String TAG = "SankalpaWatchBridge";

    private static volatile boolean isResumed = false;
    private static volatile SankalpaWatchBridgePlugin activeInstance = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        Log.i(TAG, "SankalpaWatchBridgePlugin loaded");
    }

    public static void setAppResumed(boolean resumed) {
        isResumed = resumed;
        Log.d(TAG, "setAppResumed: " + resumed);
    }

    public static boolean isAppResumed() {
        return isResumed && activeInstance != null;
    }

    public static boolean isForegroundActive() {
        return isAppResumed();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        isResumed = true;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        isResumed = false;
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        isResumed = false;
        if (activeInstance == this) {
            activeInstance = null;
        }
    }

    /**
     * Called by SankalpaWearableListenerService when a watch message arrives while foregrounded.
     * Forwards the message to the React/TypeScript runtime via notifyListeners.
     */
    public static boolean handleIncomingWatchMessage(String nodeId, String path, String rawJson) {
        SankalpaWatchBridgePlugin instance = activeInstance;
        if (instance == null || !isResumed) {
            return false;
        }

        try {
            JSObject eventData = new JSObject();
            eventData.put("nodeId", nodeId);
            eventData.put("path", path);
            eventData.put("rawJson", rawJson);

            instance.notifyListeners("watchMessage", eventData);
            return true;
        } catch (Exception e) {
            Log.e(TAG, "Error notifying listeners of watch message", e);
            return false;
        }
    }

    /**
     * Checks if the phone app is currently in the active foreground state.
     */
    @PluginMethod
    public void isForeground(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("isForeground", isAppResumed());
        call.resolve(ret);
    }

    /**
     * Sends a response JSON packet back to the watch over the Wearable Data Layer MessageClient.
     */
    @PluginMethod
    public void sendWatchResponse(PluginCall call) {
        String nodeId = call.getString("nodeId");
        String path = call.getString("path");
        String responseJson = call.getString("responseJson");

        if (nodeId == null || path == null || responseJson == null) {
            call.reject("nodeId, path, and responseJson are required");
            return;
        }

        try {
            byte[] payload = responseJson.getBytes(StandardCharsets.UTF_8);
            Task<Integer> sendTask = Wearable.getMessageClient(getContext()).sendMessage(nodeId, path, payload);

            sendTask.addOnSuccessListener(messageId -> {
                Log.d(TAG, "Sent response to watch node " + nodeId + " path " + path);
                JSObject res = new JSObject();
                res.put("success", true);
                res.put("messageId", messageId);
                call.resolve(res);
            });

            sendTask.addOnFailureListener(e -> {
                Log.e(TAG, "Failed to send response to watch node " + nodeId, e);
                call.reject("Failed to transmit to watch: " + e.getMessage());
            });
        } catch (Exception e) {
            Log.e(TAG, "Exception during sendWatchResponse", e);
            call.reject("Exception sending message: " + e.getMessage());
        }
    }

    /**
     * Saves the latest phone WatchConfigPayload into PhoneWatchSyncDatabase (so background
     * WearableListenerService can serve configs when the phone app is closed) and publishes
     * it via Wearable DataClient (/sankalpa/config) so connected/reconnecting watches update automatically.
     */
    @PluginMethod
    public void publishWatchConfig(PluginCall call) {
        String configJson = call.getString("configJson");
        String configVersion = call.getString("configVersion", "v1");

        if (configJson == null || configJson.trim().isEmpty()) {
            call.reject("configJson is required");
            return;
        }

        try {
            PhoneWatchSyncDatabase.getInstance(getContext()).saveConfig(configJson, configVersion);

            PutDataMapRequest mapReq = PutDataMapRequest.create("/sankalpa/config");
            mapReq.getDataMap().putString("configJson", configJson);
            mapReq.getDataMap().putString("configVersion", configVersion);
            mapReq.getDataMap().putLong("updatedAt", System.currentTimeMillis());
            PutDataRequest request = mapReq.asPutDataRequest().setUrgent();

            Wearable.getDataClient(getContext())
                .putDataItem(request)
                .addOnSuccessListener(dataItem -> {
                    JSObject ret = new JSObject();
                    ret.put("success", true);
                    call.resolve(ret);
                })
                .addOnFailureListener(e -> {
                    // Local SQLite cache succeeded even if DataClient isn't available (e.g. no Wear app installed)
                    Log.w(TAG, "DataClient putDataItem(/sankalpa/config) warning: " + e.getMessage());
                    JSObject ret = new JSObject();
                    ret.put("success", true);
                    ret.put("dataClientSynced", false);
                    call.resolve(ret);
                });
        } catch (Exception e) {
            Log.e(TAG, "Error publishing watch config", e);
            call.reject("Failed to publish watch config: " + e.getMessage());
        }
    }

    /**
     * Returns all watch-originated entries received while the phone app was closed/backgrounded
     * and waiting to be committed into the authoritative IndexedDB ledger.
     */
    @PluginMethod
    public void getPendingWatchEntries(PluginCall call) {
        try {
            List<PhoneWatchSyncDatabase.InboxEntry> entries =
                PhoneWatchSyncDatabase.getInstance(getContext()).getPendingEntries();

            JSArray arr = new JSArray();
            for (PhoneWatchSyncDatabase.InboxEntry entry : entries) {
                JSObject obj = new JSObject();
                obj.put("clientRequestId", entry.clientRequestId);
                obj.put("recordId", entry.recordId);
                obj.put("messagePath", entry.messagePath);
                obj.put("rawJson", entry.rawJson);
                obj.put("createdAt", entry.createdAt);
                arr.put(obj);
            }

            JSObject ret = new JSObject();
            ret.put("entries", arr);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error reading pending watch entries", e);
            call.reject("Failed reading pending watch entries: " + e.getMessage());
        }
    }

    /**
     * Marks a phone native inbox entry as committed to IndexedDB with authoritative scoring details.
     */
    @PluginMethod
    public void markWatchEntryCommitted(PluginCall call) {
        String clientRequestId = call.getString("clientRequestId");
        String recordId = call.getString("recordId", "");
        String transactionId = call.getString("transactionId", "");
        Double pointsAwarded = call.getDouble("pointsAwarded", 0.0);
        Double resultingBalance = call.getDouble("resultingBalance", 0.0);
        String breakdown = call.getString("breakdown", "");

        if (clientRequestId == null || clientRequestId.isEmpty()) {
            call.reject("clientRequestId is required");
            return;
        }

        try {
            PhoneWatchSyncDatabase.getInstance(getContext()).markEntryCommitted(
                clientRequestId,
                recordId,
                transactionId,
                pointsAwarded != null ? pointsAwarded : 0.0,
                resultingBalance != null ? resultingBalance : 0.0,
                breakdown != null ? breakdown : ""
            );
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error marking entry committed", e);
            call.reject("Failed marking entry committed: " + e.getMessage());
        }
    }

    /**
     * Marks a phone native inbox entry as permanently rejected by phone rules.
     */
    @PluginMethod
    public void markWatchEntryRejected(PluginCall call) {
        String clientRequestId = call.getString("clientRequestId");
        String errorCode = call.getString("errorCode", "VALIDATION_FAILED");
        String errorMessage = call.getString("errorMessage", "Entry rejected by phone rules.");

        if (clientRequestId == null || clientRequestId.isEmpty()) {
            call.reject("clientRequestId is required");
            return;
        }

        try {
            PhoneWatchSyncDatabase.getInstance(getContext()).markEntryRejected(
                clientRequestId,
                errorCode,
                errorMessage
            );
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error marking entry rejected", e);
            call.reject("Failed marking entry rejected: " + e.getMessage());
        }
    }

    /**
     * Records deleted watch-originated clientRequestIds and publishes a reconciliation DataItem
     * (/sankalpa/ledger_ack) so the watch updates authoritative Karma, balance, and deletions.
     */
    @PluginMethod
    public void publishLedgerReconciliation(PluginCall call) {
        String ackJson = call.getString("ackJson");
        JSArray deletedIds = call.getArray("deletedClientRequestIds");

        try {
            PhoneWatchSyncDatabase db = PhoneWatchSyncDatabase.getInstance(getContext());
            if (deletedIds != null) {
                for (int i = 0; i < deletedIds.length(); i++) {
                    String cid = deletedIds.optString(i, "");
                    if (!cid.isEmpty()) {
                        db.recordDeletedClientRequestId(cid);
                    }
                }
            }

            List<String> allDeleted = db.getDeletedClientRequestIds();
            JSONObject payload = ackJson != null && !ackJson.isEmpty()
                ? new JSONObject(ackJson)
                : new JSONObject();
            payload.put("deletedClientRequestIds", new JSONArray(allDeleted));
            payload.put("updatedAt", PhoneWatchSyncDatabase.nowIso());

            PutDataMapRequest mapReq = PutDataMapRequest.create("/sankalpa/ledger_ack");
            mapReq.getDataMap().putString("ackJson", payload.toString());
            mapReq.getDataMap().putLong("updatedAt", System.currentTimeMillis());
            PutDataRequest request = mapReq.asPutDataRequest().setUrgent();

            Wearable.getDataClient(getContext()).putDataItem(request);

            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error publishing ledger reconciliation", e);
            JSObject ret = new JSObject();
            ret.put("success", false);
            call.resolve(ret);
        }
    }
}
